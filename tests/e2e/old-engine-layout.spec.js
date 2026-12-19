/* Layout under webOS 3's flexbox (Chromium 38) — see emulateOldFlexbox() in
   helpers.js. Every screen must lay out no worse there than on a modern
   engine: nothing that fits here may end up squashed or collapsed there.

   This is how Settings broke on webOS 3: under the old rules its body was 0px
   tall, so the TV showed the header and the tabs and nothing else. */
'use strict';

const { test, expect, withProfile, xtreamProfile, press, KEY, emulateOldFlexbox, layoutProblems } = require('./helpers');

/* What the old rules break beyond what a modern engine already shows. */
async function newProblems(page) {
    const modern = await layoutProblems(page);
    await emulateOldFlexbox(page);
    await page.waitForTimeout(300);
    return (await layoutProblems(page)).filter(p => !modern.includes(p));
}

test('Settings and every one of its tabs', async ({ page }) => {
    await withProfile(page, xtreamProfile());
    await page.goto('/pages/settings.html');
    const tabs = await page.$$eval('.tab-btn', bs => bs.map(b => b.dataset.value));

    const modern = {};
    for (const tab of tabs) {
        await page.click(`.tab-btn[data-value="${tab}"]`);
        await page.waitForTimeout(250);
        modern[tab] = await layoutProblems(page);
    }
    await emulateOldFlexbox(page);
    for (const tab of tabs) {
        await page.click(`.tab-btn[data-value="${tab}"]`);
        await page.waitForTimeout(250);
        const broken = (await layoutProblems(page)).filter(p => !modern[tab].includes(p));
        expect(broken, `${tab} tab`).toEqual([]);
    }
    expect(await page.$eval('#settings-body', e => e.clientHeight)).toBeGreaterThan(300);
});

const SCREENS = [
    { name: 'home', path: '/index.html' },
    { name: 'Live TV', path: '/pages/livetv.html', ready: '.tl-row' },
    { name: 'VOD', path: '/pages/vod.html', ready: '.vod-card' },
    { name: 'VOD title details', path: '/pages/vod.html', ready: '.vod-card',
      open: async page => { await press(page, KEY.ENTER); await page.waitForSelector('#vod-detail:not([hidden])'); } },
    { name: 'Catch-up archive', path: '/pages/catchup.html', ready: '.cu-section-hdr',
      open: async page => {
          await page.locator('.cu-section-hdr', { hasText: 'News, UK' }).click();
          await page.locator('.cu-ch-row').first().click();
          await page.waitForSelector('#cu-programme-list :first-child');
      } }
];

for (const s of SCREENS) {
    test(s.name, async ({ page }) => {
        await withProfile(page, xtreamProfile());
        await page.goto(s.path);
        if (s.ready) await page.waitForSelector(s.ready);
        if (s.open) await s.open(page);
        await page.waitForTimeout(500);
        expect(await newProblems(page)).toEqual([]);
    });
}
