/* Compatibility lint — run by `npm run lint`, and by CI before every release.
 *
 * Not a style linter. It checks one thing: that the code only uses what the
 * oldest TVs can run. The targets are the "browserslist" in package.json
 * (Chromium 38 for webOS 3, Safari 7-era WebKit for webOS 1/2).
 *
 *   compat/compat        a browser API the targets lack, unless it is listed
 *                        under `polyfills` below — i.e. supplied by
 *                        dist/js/vendor/compat.js (tools/build-compat.js) or
 *                        js/polyfills.js. A new API means: add it to the
 *                        bundle, list it here — or feature-detect it and
 *                        disable the rule on that line, saying why.
 *   no-restricted-syntax the patterns that have actually broken TVs before;
 *                        each message says what to do instead.
 *   ES5 for assets/boot.js, which runs before any build step or polyfill.
 */
import compat from 'eslint-plugin-compat';

const RESTRICTED = [
    {
        selector: "CallExpression[callee.property.name=/^(catch|then)$/][callee.object.type='CallExpression'][callee.object.callee.property.name='play']",
        message: 'play() returns undefined before Chromium 50 (webOS 3), so .play().catch() throws. Check the return value first (see IPTVPlayer._play).'
    },
    {
        selector: "CallExpression[callee.property.name='addEventListener'] > ObjectExpression > Property[key.name='once']",
        message: '{ once: true } is ignored before Chromium 55 (webOS 3/4) and the listener is never removed. Remove it yourself (see IPTVPlayer._once).'
    },
    {
        selector: "MemberExpression[object.name='webOS']",
        message: 'webOS.* comes from webOSTV.js, which this app does not load. Use Dom.exitApp() or PalmServiceBridge.'
    },
    /* Built-in methods newer than Chromium 38 that compat/compat doesn't know
       about (it covers globals and some DOM APIs, not most methods). Not in
       the polyfill bundle, so they would throw on webOS 3. */
    {
        selector: "CallExpression[callee.property.name=/^(flat|flatMap|padStart|padEnd|finally|at|replaceAll|matchAll|trimStart|trimEnd)$/]",
        message: 'Not available before Chromium 63–92 (webOS 3–6) and not polyfilled. Use an ES5 equivalent, or add the core-js module in tools/build-compat.js and list it in POLYFILLS.'
    },
    {
        selector: "CallExpression[callee.property.name=/^(append|prepend|replaceWith|before|after|toggleAttribute)$/]",
        message: 'DOM convenience methods need Chromium 54+ (webOS 4). Use appendChild / insertBefore / removeChild / setAttribute.'
    },
    {
        selector: "MemberExpression[object.name='Object'][property.name=/^(fromEntries|getOwnPropertyDescriptors|hasOwn|groupBy)$/], MemberExpression[object.name='Promise'][property.name=/^(allSettled|any|withResolvers)$/], CallExpression[callee.name='structuredClone']",
        message: 'Not available on older webOS and not polyfilled. Use an ES5 equivalent, or add the core-js module in tools/build-compat.js.'
    },
    {
        selector: "CallExpression[callee.object.name='localStorage'][callee.property.name='setItem']",
        message: 'Write through Store (core/store.js): it makes room when the ~5 MB quota is full instead of silently losing the write.'
    }
];

/* Store itself, and boot.js (which runs before Store exists), may write to
   localStorage directly. */
const RESTRICTED_EXCEPT_STORAGE = RESTRICTED.filter(r => r.selector.indexOf('localStorage') === -1);

/* What the polyfill bundle and js/polyfills.js supply — keep in step with
   MODULES in tools/build-compat.js. */
const POLYFILLS = [
    'Promise', 'Map', 'Set', 'Symbol', 'Symbol.iterator',
    'Array.from', 'Array.prototype.find', 'Array.prototype.findIndex', 'Array.prototype.includes', 'Array.prototype.fill',
    'String.prototype.includes', 'String.prototype.startsWith', 'String.prototype.endsWith', 'String.prototype.repeat',
    'Object.assign', 'Object.entries', 'Object.values', 'Number.isNaN', 'Number.isFinite',
    'fetch', 'AbortController', 'Headers', 'Request', 'Response',
    'NodeList.forEach', 'Element.closest', 'Element.matches', 'Element.scrollIntoView'
];

export default [
    { ignores: ['dist/**', 'node_modules/**', 'tests/**', 'tools/**', 'assets/hls.min.js', 'assets/qrcode.js',
                'playwright.config.js', 'test-results/**', 'playwright-report/**', 'config/**'] },
    {
        files: ['js/**/*.js'],
        languageOptions: { ecmaVersion: 2022, sourceType: 'script' },
        plugins: { compat },
        settings: { polyfills: POLYFILLS },
        rules: {
            'compat/compat': 'error',
            'no-restricted-syntax': ['error'].concat(RESTRICTED)
        }
    },
    {
        files: ['js/core/store.js'],
        rules: { 'no-restricted-syntax': ['error'].concat(RESTRICTED_EXCEPT_STORAGE) }
    },
    {
        files: ['assets/boot.js'],
        languageOptions: { ecmaVersion: 5, sourceType: 'script' },
        plugins: { compat },
        settings: { polyfills: POLYFILLS },
        rules: {
            'compat/compat': 'error',
            'no-restricted-syntax': ['error'].concat(RESTRICTED_EXCEPT_STORAGE)
        }
    }
];
