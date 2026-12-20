/* tools/where.js — maps positions in the bundled scripts back to js/ source.
 *
 *   npm run where -- "TypeError: x is null  livetv.js:1:48213"
 *   npm run where < error-log.txt
 *
 * The scripts a TV runs are minified bundles (tools/build-bundles.js), so the
 * error log in Settings → Diagnostics reports places like livetv.js:1:48213.
 * Every bundle position in the text — the log's "at" or a stack trace — gets
 * its source position added: livetv.js:1:48213 (js/livetv/epg.js:312:9).
 *
 * The maps come from your last `npm run build`. They describe that build only:
 * for a TV's log, check out the version it runs first (git checkout v1.0.x &&
 * npm run build).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { TraceMap, originalPositionFor } = require('@jridgewell/trace-mapping');

const MAPS = path.join(__dirname, '..', 'dist', 'maps');
const cache = {};

/* A bundle's map is one section per file, each starting on its own line. */
function sectionsOf(bundle) {
    if (!(bundle in cache)) {
        const file = path.join(MAPS, bundle + '.map');
        cache[bundle] = fs.existsSync(file)
            ? JSON.parse(fs.readFileSync(file, 'utf8')).sections.map(function (s) {
                return { line: s.offset.line, map: new TraceMap(s.map) };
            })
            : null;
    }
    return cache[bundle];
}

function resolve(bundle, line, col) {
    const sections = sectionsOf(bundle);
    if (!sections) return null;
    let s = null;
    for (const sec of sections) if (sec.line <= line - 1) s = sec;
    if (!s) return null;
    /* Error positions count lines and columns from 1; maps count columns from 0. */
    const pos = originalPositionFor(s.map, { line: line - s.line, column: Math.max(0, col - 1) });
    if (!pos.source) return null;
    return pos.source + ':' + pos.line + ':' + (pos.column + 1) + (pos.name ? ' ' + pos.name : '');
}

function annotate(text) {
    return text.replace(/([\w.-]+\.js):(\d+):(\d+)/g, function (all, bundle, line, col) {
        const at = resolve(bundle, +line, +col);
        return at ? all + ' (' + at + ')' : all;
    });
}

if (!fs.existsSync(MAPS)) {
    console.error('No source maps in dist/maps — run `npm run build` first.');
    process.exit(1);
}
const args = process.argv.slice(2).join(' ');
if (args) console.log(annotate(args));
else {
    let input = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', function (d) { input += d; });
    process.stdin.on('end', function () { process.stdout.write(annotate(input)); });
}
