/* What goes into the .ipk — and nothing else.
 *
 * ares-package has no ignore file: it copies the whole folder it is given (it
 * leaves out only .ipk files, and the patterns in appinfo.json's `exclude`,
 * which match the end of a path anywhere in the tree). The release job used to
 * hand it the checkout, so the package carried node_modules (the build and
 * test tools), .git, the tests, and the sources the bundles are built from:
 * 30 MB, which every TV downloaded and unpacked on each update, for an app of
 * about 1 MB. The release now packages a folder holding only the files below:
 *
 *   node tools/package-files.js output/app
 *   ares-package --no-minify output/app --outdir ./output
 *
 * tests/server.js serves the app through this same list at /__ipk/, and
 * tests/e2e/package.spec.js opens every screen and page there: a file the app
 * asks for that the list leaves out fails a test, not a TV.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

/* Paths from the app folder. "dir/*.ext" is that folder's files of that type
   (not its subfolders). appinfo.json's own files — the page it starts and the
   icons — are added from it, so they can't drift apart. */
const SHIP = [
    'appinfo.json',
    'index.html', 'pages/*.html',
    'config/config.js',             // blank defaults, loaded before each page's own scripts
    'assets/*.js',                  // boot.js, hls.min.js (loaded when a stream needs it), qrcode.js
    'dist/css/*.css',
    'dist/bundles/*.js',
    'dist/js/vendor/compat.js',     // the polyfills, for the engines that need them (assets/boot.js)
    'dist/js/vod-search-worker.js',
    'dist/js/data/models.js'        // which that worker imports, from its own folder
];
const APPINFO_FILES = ['main', 'icon', 'largeIcon', 'splashBackground', 'bgImage'];

function list(root) {
    root = root || ROOT;
    const out = [];
    for (const entry of SHIP) {
        const m = /^(.+)\/\*(\.\w+)$/.exec(entry);
        if (!m) { out.push(entry); continue; }
        const dir = path.join(root, m[1]);
        for (const name of fs.readdirSync(dir).sort()) {
            if (name.endsWith(m[2]) && fs.statSync(path.join(dir, name)).isFile()) out.push(m[1] + '/' + name);
        }
    }
    const info = JSON.parse(fs.readFileSync(path.join(root, 'appinfo.json'), 'utf8'));
    for (const key of APPINFO_FILES) {
        if (info[key] && out.indexOf(info[key]) < 0) out.push(info[key]);
    }
    return out;
}

/* Copies the list into `dest`, emptied first. A listed file that is missing
   throws: a package without a file the app loads must not be released. */
function copy(dest, root) {
    root = root || ROOT;
    dest = path.resolve(dest);
    const back = path.relative(dest, root);
    if (!back.startsWith('..')) throw new Error('package-files: ' + dest + ' holds the app folder itself');
    fs.rmSync(dest, { recursive: true, force: true });
    const files = list(root);
    let bytes = 0;
    for (const rel of files) {
        const to = path.join(dest, rel);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(path.join(root, rel), to);
        bytes += fs.statSync(to).size;
    }
    return { files: files.length, bytes: bytes };
}

if (require.main === module) {
    const dest = process.argv[2];
    if (!dest) {
        console.error('usage: node tools/package-files.js <folder>');
        process.exit(1);
    }
    const r = copy(dest);
    console.log('package-files: ' + r.files + ' files, ' + Math.round(r.bytes / 1024) + ' KB → ' + dest);
}

module.exports = { list: list, copy: copy };
