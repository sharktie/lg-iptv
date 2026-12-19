/* Catch-up: archive channels and their past programmes. */
'use strict';

const { test, expect, withProfile, xtreamProfile } = require('./helpers');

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
