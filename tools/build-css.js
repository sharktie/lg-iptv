/* tools/build-css.js — makes the stylesheets work on every webOS version.
 *
 * Reads assets/*.css and writes dist/css/*.css. The pages load dist/, never
 * assets/, exactly as they do for the Babel output in dist/js. Run by
 * `npm run build`, so CI regenerates it before packaging.
 *
 * Standard PostCSS plugins, configured by the "browserslist" targets in
 * package.json (Chromium 38 for webOS 3, Safari 7-era WebKit for webOS 1/2):
 *
 *   postcss-custom-properties  every colour and most sizes are `var(--…)`,
 *                              which Chromium 38 doesn't have — without a
 *                              resolved copy in front of each, webOS 3 drew
 *                              black text on a black page. base.css's :root is
 *                              supplied to every file by postcss-global-data.
 *   autoprefixer               -webkit- flexbox/transform/animation copies,
 *                              @-webkit-keyframes for Chromium < 43.
 *   flex-gap-fallback          margins in place of flex `gap` (Chromium < 84)
 *                              — tools/postcss-flex-gap-fallback.js, the one
 *                              piece no published plugin does without custom
 *                              properties.
 *
 * Each runs as its own pass so the order is exactly as listed. Comments are
 * stripped from the output: they are most of these files, and the TV parses
 * every byte on every page load.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const postcss = require('postcss');
const globalData = require('@csstools/postcss-global-data');
const customProperties = require('postcss-custom-properties');
const autoprefixer = require('autoprefixer');
const flexGapFallback = require('./postcss-flex-gap-fallback');

const ROOT    = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'assets');
const OUT_DIR = path.join(ROOT, 'dist', 'css');

const stripComments = { postcssPlugin: 'strip-comments', OnceExit(root) { root.walkComments(function (c) { c.remove(); }); } };

/* Every var() declaration must end up with a plain copy in front of it — the
   one webOS 3 actually uses. A var() that can't be resolved (a typo, or a
   variable defined in a file this page doesn't load) gets no copy, and on
   webOS 3 that property silently vanishes: how the whole app went black.
   So that fails the build instead. */
function assertFallbacks(file, problems) {
    return {
        postcssPlugin: 'assert-var-fallbacks',
        OnceExit(root) {
            root.walkDecls(function (d) {
                if (d.prop.indexOf('--') === 0 || d.value.indexOf('var(') === -1) return;
                for (let p = d.prev(); p; p = p.prev()) {
                    if (p.type === 'decl' && p.prop === d.prop && p.value.indexOf('var(') === -1) return;
                }
                problems.push('assets/' + file + ':' + (d.source && d.source.start ? d.source.start.line : '?') +
                              '  ' + d.prop + ': ' + d.value);
            });
        }
    };
}

async function buildOne(file, problems) {
    const from = path.join(SRC_DIR, file), to = path.join(OUT_DIR, file);
    let css = fs.readFileSync(from, 'utf8');
    const passes = [
        [globalData({ files: [path.join(SRC_DIR, 'base.css')] }), customProperties({ preserve: true })],
        [assertFallbacks(file, problems), flexGapFallback()],
        /* remove:false — never delete a prefix the stylesheet wrote by hand
           (the -webkit-box used for -webkit-line-clamp text clamping is one). */
        [autoprefixer({ remove: false, flexbox: 'no-2009' }), stripComments]
    ];
    for (const plugins of passes) {
        css = (await postcss(plugins).process(css, { from, to, map: false })).css;
    }
    const header = '/* Generated from assets/' + file + ' by tools/build-css.js — edit the source, not this file. */\n';
    fs.writeFileSync(to, header + css.replace(/\n{3,}/g, '\n\n').trim() + '\n');
}

async function build() {
    const files = fs.readdirSync(SRC_DIR).filter(function (f) { return /\.css$/i.test(f); }).sort();
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const problems = [];
    for (const f of files) await buildOne(f, problems);
    if (problems.length) {
        console.error('build-css: var() with no resolvable value — webOS 3 would drop these:\n  ' + problems.join('\n  '));
        process.exit(1);
    }
    console.log('build-css: ' + files.length + ' stylesheets → dist/css');
}

build().catch(function (err) { console.error(err); process.exit(1); });
