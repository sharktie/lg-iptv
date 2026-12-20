/* index.html as one page (js/shell.js): Home, Live TV, VOD and Catch-up are
   screens of it. A screen opens once and is then kept; only the one in front
   is visible and takes keys; the player and Settings are still pages. */
'use strict';

const { test, expect, seed, withProfile, xtreamProfile, press, KEY, expectPlaying, resetPanel, panelStats } = require('./helpers');

/* Home, with a marker that only survives while this stays one document. */
async function home(page) {
    await withProfile(page, xtreamProfile());
    await resetPanel(page);
    await page.goto('/index.html');
    await expect(page.locator('#tile-livetv')).toHaveClass(/tv-focus-visible/);
    await page.evaluate(() => { window.__samePage = true; });
}
const samePage = page => page.evaluate(() => window.__samePage === true);

const firstCard = page => page.locator('.vod-rail .vod-card:not(.vod-skeleton)').first();

test('Live TV opens in the same page and is kept: Home and straight back to the channel', async ({ page }) => {
    await home(page);
    await press(page, KEY.ENTER);                                   // Live TV tile
    await expect(page.locator('#status')).toHaveText(/\d+ channels/);
    expect(page.url()).toMatch(/\/index\.html#livetv$/);
    await expect(page.locator('#home')).toBeHidden();
    await press(page, KEY.ENTER);                                   // play the first channel
    await expectPlaying(page);
    await page.evaluate(() => { document.getElementById('channel-list').__kept = true; });

    await press(page, KEY.BACK);                                    // Home
    await expect(page.locator('#home')).toBeVisible();
    await expect(page.locator('#tile-livetv')).toHaveClass(/tv-focus-visible/);
    await expect(page.locator('#channel-list')).toBeHidden();
    expect(await page.$eval('#player', v => v.paused)).toBe(true);  // the decoder is handed back
    expect(page.url()).toMatch(/\/index\.html$/);
    expect(await samePage(page)).toBe(true);

    // Live TV again. Its styles apply the moment it is shown, because that is
    // when it measures its list (Nav.onEnter in app.js); unstyled, the list is
    // as tall as all its rows.
    const listHeight = await page.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 13, bubbles: true }));
        return document.getElementById('channel-list-wrap').clientHeight;
    });
    expect(listHeight).toBeGreaterThan(0);
    expect(listHeight).toBeLessThan(await page.evaluate(() => innerHeight));
    await expect(page.locator('#channel-list')).toBeVisible();
    expect(await page.evaluate(() => document.getElementById('channel-list').__kept)).toBe(true);
    // Drawn for its real height: a screenful of rows, not all 120. Measured
    // before its styles were back, the list was as tall as every row.
    expect(await page.locator('#channel-list > .tl-row').count()).toBeLessThan(30);
    await expect(page.locator('.tl-row[data-sid="1000"] .tl-col1')).toHaveClass(/tv-focus-visible/);
    await expectPlaying(page);                                      // the channel it was playing
    await expect(page.locator('#preview-channel-name')).toHaveText('Channel 1');
});

test('only the screen in front takes keys, and VOD comes back where it was', async ({ page }) => {
    await home(page);
    await press(page, KEY.RIGHT);                                   // VOD tile
    await press(page, KEY.ENTER);
    await expect(firstCard(page)).toBeVisible();
    await press(page, KEY.RIGHT);                                   // second card of the first rail
    const focused = await page.$eval('.vod-card.tv-focus-visible', c => c.textContent);

    await press(page, KEY.BACK);                                    // rails → sidebar
    await press(page, KEY.BACK);                                    // sidebar → Home
    await expect(page.locator('#home')).toBeVisible();
    await expect(page.locator('#tile-vod')).toHaveClass(/tv-focus-visible/);
    const vod = await page.evaluate(() => [zone, railIndex, cardIndex]);
    await press(page, KEY.LEFT);                                    // Home moves…
    await press(page, KEY.DOWN);
    await press(page, KEY.UP);
    await expect(page.locator('#tile-livetv')).toHaveClass(/tv-focus-visible/);
    expect(await page.evaluate(() => [zone, railIndex, cardIndex])).toEqual(vod);   // …VOD doesn't

    await press(page, KEY.RIGHT);
    await press(page, KEY.ENTER);                                   // VOD again
    await expect(firstCard(page)).toBeVisible();
    expect(await samePage(page)).toBe(true);
    await press(page, KEY.RIGHT);                                   // sidebar → rails, on the same card
    await expect(page.locator('.vod-card.tv-focus-visible')).toHaveText(focused);
});

test('the player is a page of its own, and BACK from it lands on VOD again', async ({ page }) => {
    await home(page);
    await press(page, KEY.RIGHT);
    await press(page, KEY.ENTER);                                   // VOD
    await expect(firstCard(page)).toBeVisible();
    await press(page, KEY.RIGHT);
    await press(page, KEY.ENTER);                                   // detail
    await expect(page.locator('#vod-detail')).toBeVisible();
    await press(page, KEY.ENTER);                                   // Play
    await page.waitForURL(/\/pages\/player\.html\?/);
    await expectPlaying(page);

    await press(page, KEY.BACK);
    await page.waitForURL(/\/index\.html#vod$/);
    await expect(firstCard(page)).toBeVisible();
    await expect(page.locator('#home')).toBeHidden();
    await press(page, KEY.BACK);                                    // rails → sidebar
    await press(page, KEY.BACK);                                    // → Home, in this page
    await expect(page.locator('#home')).toBeVisible();
    expect(page.url()).toMatch(/\/index\.html$/);
});

test('index.html#catchup starts on Catch-up', async ({ page }) => {
    await withProfile(page, xtreamProfile());
    await page.goto('/index.html#catchup');
    await page.reload();                                            // a hash change alone isn't a load
    await expect(page.locator('#cu-status')).toHaveText('24 channels');
    await expect(page.locator('#home')).toBeHidden();
    await press(page, KEY.BACK);
    await expect(page.locator('#home')).toBeVisible();
    await expect(page.locator('#cu-status')).toBeHidden();
});

test('leaving Live TV before its code has arrived, then coming back', async ({ page }) => {
    await home(page);
    let release;
    const held = new Promise(r => { release = r; });
    await page.route('**/dist/bundles/livetv.js', async route => { await held; await route.continue(); });

    await press(page, KEY.ENTER);                                   // Live TV starts loading…
    await expect(page.locator('#channel-list')).toBeAttached();
    await press(page, KEY.BACK);                                    // …and BACK goes home meanwhile
    await expect(page.locator('#home')).toBeVisible();
    release();
    // Its code runs while it's hidden: the list is built, out of sight.
    await expect.poll(() => page.evaluate(() => typeof _vsChannels !== 'undefined' && _vsChannels.length)).toBeGreaterThan(0);
    await expect(page.locator('#channel-list')).toBeHidden();
    await expect(page.locator('#tile-livetv')).toHaveClass(/tv-focus-visible/);
    // Its styles arrived too, and stay off while Home is in front.
    expect(await page.evaluate(() => Array.prototype.filter.call(document.styleSheets, s => !s.disabled)
        .map(s => (s.ownerNode.getAttribute('data-href') || s.ownerNode.getAttribute('href')).split('/').pop())))
        .toEqual(['base.css', 'home.css']);

    await press(page, KEY.ENTER);
    await expect(page.locator('#channel-list')).toBeVisible();
    // Rows measured and placed now that they have a size: each starts where
    // the one above it ends, and they fill the list's viewport.
    const rows = await page.$$eval('#channel-list > .tl-row', rs => rs.map(r => [r.offsetTop, r.offsetHeight])
        .sort((a, b) => a[0] - b[0]));
    expect(rows.length).toBeGreaterThan(3);
    expect(rows.length).toBeLessThan(30);                           // a screenful, not all 120
    for (let i = 1; i < rows.length; i++) expect(rows[i][0]).toBe(rows[i - 1][0] + rows[i - 1][1]);
    const view = await page.$eval('#channel-list-wrap', w => w.clientHeight);
    expect(rows[rows.length - 1][0] + rows[rows.length - 1][1]).toBeGreaterThanOrEqual(view);
    await expect(page.locator('.tl-row[data-sid="1000"] .tl-col1')).toHaveClass(/tv-focus-visible/);
});

test('Settings is a page of its own, and leaving it reloads into Home', async ({ page }) => {
    await home(page);
    await press(page, KEY.RIGHT, 2);                                // Catch-up tile
    await press(page, KEY.DOWN);                                    // Settings tile
    await press(page, KEY.ENTER);
    await page.waitForURL(/\/pages\/settings\.html$/);
    await page.click('#back-btn');
    await page.waitForURL(/\/index\.html$/);
    await expect(page.locator('#tile-livetv')).toHaveClass(/tv-focus-visible/);
});

test('an error is logged against the screen it happened on', async ({ page }) => {
    await home(page);
    await press(page, KEY.RIGHT);
    await press(page, KEY.ENTER);                                   // VOD
    await expect(firstCard(page)).toBeVisible();
    const where = await page.evaluate(() => {
        window.ErrorLog.record('boom', 'http://x/dist/bundles/vod.js', 1, 2, '');
        const e = window.ErrorLog.list()[0];
        window.ErrorLog.clear();
        return e.page + ' ' + e.at;
    });
    expect(where).toBe('index.html#vod vod.js:1:2');
});

test('with Screens set to "load each time", Home opens Live TV as a page', async ({ page }) => {
    const profile = xtreamProfile();
    await seed(page, { iptv_profiles: [profile], iptv_active_profile: profile.id, iptv_keep_screens: 0 });
    await page.goto('/index.html');
    await press(page, KEY.ENTER);
    await page.waitForURL(/\/pages\/livetv\.html$/);
    await expect(page.locator('#status')).toHaveText(/\d+ channels/);
    await press(page, KEY.BACK);
    await page.waitForURL(/\/index\.html$/);
});

/* Home stays loaded under Live TV, and its prefetch of the channel list
   (js/prewarm.js, 4 s after Home appears) used to download the list a second
   time beside Live TV's own download. Held responses make both overlaps
   happen at any speed. */
async function holdChannelList(page, ms) {
    const state = { requests: 0, release: null };
    const held = new Promise(r => { state.release = r; });
    if (ms) setTimeout(() => state.release(), ms);
    await page.route(/action=get_live_streams/, async route => {
        if (++state.requests === 1) await held;
        await route.continue();
    });
    return state;
}

test('Live TV opened while Home is prefetching the channel list waits for that download', async ({ page }) => {
    await home(page);
    const list = await holdChannelList(page);
    await expect.poll(() => list.requests, { timeout: 10000 }).toBe(1);   // the prefetch's, held
    await press(page, KEY.ENTER);
    await expect(page.locator('#status')).toHaveText('Loading channels…');
    await page.waitForTimeout(800);
    expect(list.requests).toBe(1);
    list.release();
    await expect(page.locator('#status')).toHaveText('120 channels');
    await expect(page.locator('.tl-row').first()).toBeVisible();
    expect((await panelStats(page)).liveLists).toBe(1);
});

test("Live TV opened before Home's prefetch starts: the prefetch stays away", async ({ page }) => {
    await home(page);
    const list = await holdChannelList(page, 5500);   // Live TV's own download outlasts the prefetch's 4 s
    await press(page, KEY.ENTER);
    await expect(page.locator('#status')).toHaveText('120 channels', { timeout: 15000 });
    await page.waitForTimeout(1000);
    expect(list.requests).toBe(1);
    expect((await panelStats(page)).liveLists).toBe(1);
});
