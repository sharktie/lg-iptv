/* Live TV: channels, guide, playback, and recovering a stream that freezes. */
'use strict';

const { test, expect, withProfile, xtreamProfile, m3uProfile, press, KEY, PANEL,
        FROZEN_ID, panelStats, resetPanel, expectPlaying } = require('./helpers');

async function openLiveTv(page, profile) {
    await withProfile(page, profile || xtreamProfile());
    await resetPanel(page);
    await page.goto('/pages/livetv.html');
    await expect(page.locator('#status')).toHaveText(/\d+ channels/);
}

test('channels and categories load, including a name with a comma', async ({ page }) => {
    await openLiveTv(page);
    await expect(page.locator('#status')).toHaveText('120 channels');
    await expect(page.locator('#channel-list .tl-row').first()).toBeVisible();
    await expect(page.locator('.cat-sub-btn', { hasText: 'News, UK' })).toHaveCount(1);
});

/* Found by this suite: the ring was placed before the list was drawn, so
   Live TV opened with nothing focused and an early OK did nothing. */
test('the first channel has the focus ring as soon as the list appears', async ({ page }) => {
    await openLiveTv(page);
    await expect(page.locator('.tl-row[data-sid="1000"] .tl-col1')).toHaveClass(/tv-focus-visible/);
    await press(page, KEY.ENTER);
    await expect(page.locator('#preview-channel-name')).toHaveText('Channel 1');
});

test('the guide is fetched for the rows on screen, not the whole list', async ({ page }) => {
    await openLiveTv(page);
    await expect(page.locator('.tl-row .tl-block-title').first()).toBeVisible();
    await page.waitForTimeout(1500);
    const { epg } = await panelStats(page);
    expect(epg).toBeGreaterThan(0);
    expect(epg).toBeLessThan(60);          // 120 channels in the list
});

test('guide titles in non-Latin scripts decode correctly', async ({ page }) => {
    await openLiveTv(page);
    await expect(page.locator('.tl-row[data-sid="1001"] .tl-block-title').first()).toContainText('Café Ελληνικά');
});

test('OK on a channel plays it and fills the now/next panel', async ({ page }) => {
    await openLiveTv(page);
    await press(page, KEY.DOWN);
    await press(page, KEY.ENTER);
    await expectPlaying(page);
    await expect(page.locator('#player-msg')).toBeHidden();
    await expect(page.locator('#preview-channel-name')).toHaveText('Café Ελληνικά 2');
    await expect(page.locator('#epg-now-title')).toContainText('on 1001');
});

test('CH+/CH- change channel', async ({ page }) => {
    await openLiveTv(page);
    await press(page, KEY.ENTER);
    await expectPlaying(page);
    await press(page, 34);                         // CH- (Page Down) — next row
    await expect(page.locator('#preview-channel-name')).toHaveText('Café Ελληνικά 2');
    await expectPlaying(page);
});

test('fullscreen covers the screen and BACK leaves it', async ({ page }) => {
    await openLiveTv(page);
    await press(page, KEY.ENTER);
    await expectPlaying(page);
    await press(page, KEY.ENTER);                  // OK on the playing channel → fullscreen
    await expect(page.locator('body')).toHaveClass(/livetv-fs/);
    const box = await page.locator('#pip-wrap').boundingBox();
    expect(box).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    await press(page, KEY.BACK);
    await expect(page.locator('body')).not.toHaveClass(/livetv-fs/);
});

test('a broken stream ends on the error banner, not a spinner', async ({ page }) => {
    await openLiveTv(page);
    await page.evaluate(p => window.player.play(p + '/live/user/pass/missing.m3u8', { key: 'ch:missing' }), PANEL);
    await expect(page.locator('#player-msg')).toContainText('Press RED', { timeout: 30000 });
});

/* The webOS 26 report: the native player's playlist stops advancing, the
   picture freezes with no error event. The app must notice and recover on
   its own — before the fix this channel froze for good. */
test('a live stream that freezes recovers by itself', async ({ page }) => {
    test.setTimeout(120000);
    await openLiveTv(page);
    await page.evaluate(id => {
        const ch = allChannels.find(c => c.stream_id === id);
        selectChannel(ch);
    }, FROZEN_ID);
    await expectPlaying(page);
    // Well past the fixture's 8s window, the freeze threshold and the recovery.
    await page.waitForTimeout(30000);
    await expectPlaying(page);
    await expect(page.locator('#player-msg')).toBeHidden();
});

test('a profile XMLTV guide replaces the panel guide for matching channels', async ({ page }) => {
    await openLiveTv(page, xtreamProfile({ epg_url: PANEL + '/epg.xml' }));
    await expect(page.locator('.tl-row[data-sid="1000"] .tl-block-title').first()).toContainText('XMLTV News & ');
    // Channels the guide doesn't cover keep the panel's own listings.
    await expect(page.locator('.tl-row[data-sid="1007"] .tl-block-title').first()).toContainText('on 1007');
});

test('an M3U profile loads, uses its own guide, and plays', async ({ page }) => {
    await openLiveTv(page, m3uProfile());
    await expect(page.locator('#status')).toHaveText('30 channels');
    await expect(page.locator('.cat-sub-btn', { hasText: 'Group, 1' })).toHaveCount(1);
    await expect(page.locator('.tl-row .tl-block-title', { hasText: 'XMLTV News' }).first()).toBeVisible();
    await press(page, KEY.ENTER);
    await expectPlaying(page);
});

test('the channel list is cached for the next visit', async ({ page }) => {
    await openLiveTv(page);
    await page.goto('/pages/livetv.html');
    await expect(page.locator('#status')).toHaveText(/120 channels/);
    expect(await page.evaluate(() => !!Store.cacheGet('iptv_ch_v2', 3600000))).toBe(true);
});
