/* Catch-up: archive channels and their past programmes. */
'use strict';

const { test, expect, withProfile, xtreamProfile, resetPanel, panelStats } = require('./helpers');

test('archive channels are grouped by category and list their programmes', async ({ page }) => {
    await withProfile(page, xtreamProfile());
    await page.goto('/pages/catchup.html');
    await expect(page.locator('#cu-status')).toHaveText('24 channels');   // every 5th of 120
    await expect(page.locator('.cu-section-hdr', { hasText: 'News, UK' })).toHaveCount(1);
    await expect(page.locator('#cu-archive')).toBeHidden();

    await page.locator('.cu-section-hdr', { hasText: 'News, UK' }).click();
    await page.locator('.cu-ch-row').first().click();
    await expect(page.locator('#cu-archive')).toBeVisible();
    await expect(page.locator('#cu-programme-list')).toContainText('Show 0 on 1000');

    // One pane at a time, and the hidden one takes no room. Its display:flex
    // used to beat the hidden attribute, so Continue Watching kept the top half
    // of the screen and pushed the programme list into the bottom half.
    await expect(page.locator('#cu-cw')).toBeHidden();
    const [contentTop, archiveTop] = await page.evaluate(() =>
        ['cu-content', 'cu-archive'].map(id => document.getElementById(id).getBoundingClientRect().top));
    expect(archiveTop).toBe(contentTop);
});

/* Catch-up downloaded the provider's whole channel list each time it opened.
   A list saved minutes ago is used as it is; one saved days ago is shown at
   once and refreshed behind it. */
test('a list saved minutes ago is not downloaded again; one saved days ago shows at once', async ({ page }) => {
    await withProfile(page, xtreamProfile());
    await page.goto('/pages/catchup.html');
    await expect(page.locator('#cu-status')).toHaveText('24 channels');
    await resetPanel(page);
    await page.goto('/pages/catchup.html');
    await expect(page.locator('#cu-status')).toHaveText('24 channels');
    await page.waitForTimeout(1500);
    expect((await panelStats(page)).liveLists).toBe(0);

    const key = await page.evaluate(() => {
        const k = Object.keys(localStorage).filter(x => x.indexOf('cu_channels_') === 0)[0];
        const e = JSON.parse(localStorage.getItem(k));
        e.ts -= 2 * 24 * 3600e3;
        localStorage.setItem(k, JSON.stringify(e));
        return k;
    });
    let release;
    const held = new Promise(r => { release = r; });
    await page.route(/action=get_live_streams/, async route => { await held; await route.continue(); });
    await page.goto('/pages/catchup.html');
    await expect(page.locator('#cu-status')).toHaveText('24 channels');
    await expect(page.locator('.cu-section-hdr').first()).toBeVisible();
    release();
    await expect.poll(async () => (await panelStats(page)).liveLists).toBe(1);
    await expect.poll(() => page.evaluate(k => Date.now() - Store.cacheTs(k), key)).toBeLessThan(60e3);
});
