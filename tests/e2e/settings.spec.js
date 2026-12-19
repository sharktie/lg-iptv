/* Settings: creating a profile, logging in, and the diagnostics a user sends us. */
'use strict';

const { test, expect, seed, withProfile, xtreamProfile, press, KEY, PANEL, USER, PASS } = require('./helpers');

async function newProfile(page, { url, user, pass }) {
    await page.goto('/pages/settings.html');
    await page.click('#empty-add-profile-btn');
    await page.fill('#prof-name', 'My TV');
    await page.fill('#prof-username', user);
    await page.fill('#prof-password', pass);
    await page.fill('#url-list .url-row input', url);
    await page.click('#save-profile-btn');
}

test('a server typed without http:// still connects', async ({ page }) => {
    await seed(page, {});
    await newProfile(page, { url: PANEL.replace(/^http:\/\//, '') + '/', user: USER, pass: PASS });
    await page.waitForURL(/index\.html$/, { timeout: 15000 });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('iptv_profiles'))[0].server_urls);
    expect(saved).toEqual([PANEL]);
});

test('a wrong password says so instead of "could not reach"', async ({ page }) => {
    await seed(page, {});
    await newProfile(page, { url: PANEL, user: USER, pass: 'wrong' });
    await expect(page.locator('#profile-status')).toContainText('username or password is incorrect');
});

test('an unreachable server gives up and says so', async ({ page }) => {
    await seed(page, {});
    await newProfile(page, { url: 'http://127.0.0.1:9', user: USER, pass: PASS });
    await expect(page.locator('#profile-status')).toContainText('Could not reach any server', { timeout: 30000 });
});

test('diagnostics lists recorded errors and builds a scannable report', async ({ page }) => {
    await withProfile(page, xtreamProfile());
    await page.goto('/pages/settings.html');
    // A recorded error from "another screen" — plus credentials that must not leak.
    await page.evaluate((u) => window.ErrorLog.record(
        'TypeError: boom fetching http://h/live/' + u + '/secret/1.m3u8', 'http://x/dist/js/app.js', 12, 3, ''), USER);
    await page.click('.tab-btn[data-value="diag"]');
    await expect(page.locator('#diag-list')).toContainText('TypeError: boom');

    await page.click('#diag-report-btn');
    const overlay = page.locator('#report-overlay');
    await expect(overlay).toBeVisible();
    await expect(overlay.locator('#report-qr img')).toHaveAttribute('src', /^data:image\/gif;base64,/);
    const text = await overlay.locator('#report-text').textContent();
    expect(text).toContain('TypeError: boom');
    expect(text).toContain('app.js:12');
    expect(text).not.toContain('secret');
    expect(text).not.toContain(PASS);

    await press(page, KEY.BACK);
    await expect(overlay).toHaveCount(0);

    // Clear the log so the test's own error check passes.
    await page.click('#diag-clear-btn');
    await expect(page.locator('#diag-list')).toContainText('No script errors');
});

test('clearing the cache empties every cache family but keeps user data', async ({ page }) => {
    await withProfile(page, xtreamProfile());
    await page.evaluate(() => {
        const now = Date.now();
        localStorage.setItem('iptv_ch_v2', JSON.stringify({ ts: now, data: [1] }));
        localStorage.setItem('vod_content_x_movie_1', JSON.stringify({ ts: now, data: [1] }));
        localStorage.setItem('iptv_epg_v2:xt:abc', JSON.stringify({ ts: now, data: {} }));
        localStorage.setItem('vod_progress', JSON.stringify({ 'm:1': { pos: 40 } }));
    });
    await page.goto('/pages/settings.html');
    await page.click('.tab-btn[data-value="cache"]');
    await page.click('#cfg-clear-cache-btn');
    const left = await page.evaluate(() => Object.keys(localStorage).sort());
    expect(left).toContain('vod_progress');
    expect(left).toContain('iptv_profiles');
    expect(left.filter(k => /^(iptv_ch_v2|vod_content_|iptv_epg_v2)/.test(k))).toEqual([]);
});
