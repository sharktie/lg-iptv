/* Which TVs get the polyfill bundle. assets/boot.js decides, and each page
 * writes dist/js/vendor/compat.js in below Chromium 67 or wherever a feature
 * the app relies on is missing; everywhere else it is never loaded. */
'use strict';

const { test, expect, withProfile, xtreamProfile } = require('./helpers');

const webOS = chromium => 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) ' +
                          'Chrome/' + chromium + '.0.0.0 Safari/537.36 WebAppManager';

/* The file name of every external <script> in the document, in order. */
const scripts = page => page.evaluate(() =>
    Array.prototype.filter.call(document.scripts, s => s.src).map(s => s.getAttribute('src').split('/').pop()));

test('a modern engine never loads the bundle', async ({ page }) => {
    const asked = [];
    page.on('request', r => { if (/compat\.js/.test(r.url())) asked.push(r.url()); });
    await withProfile(page, xtreamProfile());
    await page.goto('/pages/livetv.html');
    await page.waitForSelector('.tl-row');
    expect(await page.evaluate(() => Platform.polyfills)).toBe(false);
    expect(asked).toEqual([]);
});

test.describe('webOS 3 (Chromium 38)', () => {
    test.use({ userAgent: webOS(38) });

    test('gets the bundle just before the app\'s own scripts', async ({ page }) => {
        await withProfile(page, xtreamProfile());
        for (const [path, ready] of [['/index.html', '#tile-livetv'], ['/pages/livetv.html', '.tl-row'],
                                     ['/pages/settings.html', '#settings-body']]) {
            await page.goto(path);
            await page.waitForSelector(ready);
            expect(await page.evaluate(() => Platform.polyfills), path).toBe(true);
            const s = await scripts(page);
            expect(s.indexOf('compat.js'), path).toBeGreaterThan(s.indexOf('boot.js'));
            expect(s.indexOf('compat.js'), path).toBe(s.indexOf('core.js') - 1);
        }
    });
});

test.describe('webOS 5.40 (Chromium 68 without AbortController)', () => {
    test.use({ userAgent: webOS(68) });

    test('a new enough engine missing a feature still gets the bundle', async ({ page }) => {
        await page.addInitScript(() => { delete window.AbortController; delete window.AbortSignal; });
        await withProfile(page, xtreamProfile());
        await page.goto('/index.html');
        await page.waitForSelector('#tile-livetv');
        expect(await page.evaluate(() => Platform.polyfills)).toBe(true);
        expect(await page.evaluate(() => typeof AbortController)).toBe('function');
    });
});
