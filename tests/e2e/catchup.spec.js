/* Catch-up: archive channels and their past programmes. */
'use strict';

const { test, expect, withProfile, xtreamProfile } = require('./helpers');

test('archive channels are grouped by category and list their programmes', async ({ page }) => {
    await withProfile(page, xtreamProfile());
    await page.goto('/pages/catchup.html');
    await expect(page.locator('#cu-status')).toHaveText('24 channels');   // every 5th of 120
    await expect(page.locator('.cu-section-hdr', { hasText: 'News, UK' })).toHaveCount(1);

    await page.locator('.cu-section-hdr', { hasText: 'News, UK' }).click();
    await page.locator('.cu-ch-row').first().click();
    await expect(page.locator('#cu-archive')).toBeVisible();
    await expect(page.locator('#cu-programme-list')).toContainText('Show 0 on 1000');
});
