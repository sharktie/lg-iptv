/* End-to-end tests: the real pages, in real Chrome, against the fake provider
 * in tests/server.js. Run with `npm run test:e2e` (CI runs it before every
 * release; see .github/workflows/update-index.yml).
 *
 * Google Chrome rather than Playwright's bundled Chromium: the open-source
 * build can't decode H.264/AAC, and most of what's worth testing here is
 * playback. Chrome is preinstalled on GitHub's runners. Locally, without
 * Chrome, run with PW_CHANNEL=msedge — Edge is Chromium with the same codecs.
 *
 * This is a modern engine, so it proves behaviour, not old-TV compatibility —
 * that is what `npm run lint` (Chromium 38 API/CSS checks) and the unit tests
 * of the polyfill bundle cover.
 */
'use strict';

const { defineConfig } = require('@playwright/test');
const { APP_PORT } = require('./tests/server.js');

module.exports = defineConfig({
    testDir: 'tests/e2e',
    timeout: 90000,
    expect: { timeout: 15000 },
    /* One worker: the fake panel keeps request counters the tests read. */
    workers: 1,
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
    use: {
        baseURL: 'http://localhost:' + APP_PORT,
        channel: process.env.PW_CHANNEL || 'chrome',
        viewport: { width: 1920, height: 1080 },
        trace: 'retain-on-failure',
        launchOptions: {
            /* webOS apps may start playback without a user gesture; Chrome's
               desktop default would have every test start muted instead. */
            args: ['--autoplay-policy=no-user-gesture-required']
        }
    },
    webServer: {
        command: 'node tests/server.js',
        url: 'http://localhost:' + APP_PORT + '/index.html',
        reuseExistingServer: !process.env.CI,
        timeout: 20000
    }
});
