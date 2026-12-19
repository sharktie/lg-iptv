/* VOD: every route into the player must build the right stream URL — the
   file type is part of it, and half the fake panel's movies are .mkv. */
'use strict';

const { test, expect, withProfile, xtreamProfile, press, KEY, expectPlaying } = require('./helpers');

async function openVod(page) {
    await withProfile(page, xtreamProfile());
    await page.goto('/pages/vod.html');
    await expect(page.locator('.vod-rail .vod-card:not(.vod-skeleton)').first()).toBeVisible();
}

async function expectPlayerFor(page, idAndExt) {
    await page.waitForURL(/player\.html/);
    expect(decodeURIComponent(page.url())).toContain('/' + idAndExt + '&');
    await expectPlaying(page);
    await expect(page.locator('#player-msg')).toBeHidden();
}

test('a movie from the rails plays', async ({ page }) => {
    await openVod(page);
    await press(page, KEY.RIGHT);            // Movie 1-1 → id 5101, an .mkv
    await press(page, KEY.ENTER);            // detail
    await expect(page.locator('#vod-detail')).toBeVisible();
    await press(page, KEY.ENTER);            // Play
    await expectPlayerFor(page, '5101.mkv');
});

/* The webOS 22 report: titles opened from search were requested as ".mp4". */
test('a movie found by search plays with its real file type', async ({ page }) => {
    await openVod(page);
    await page.evaluate(() => openSearch());
    await page.fill('#vod-search-input', 'movie 1-3');
    await expect(page.locator('#vod-search-grid .vod-card')).toHaveCount(1);
    await press(page, KEY.DOWN);             // into the results
    await press(page, KEY.ENTER);            // detail
    await expect(page.locator('#vod-detail')).toBeVisible();
    await press(page, KEY.ENTER);            // Play
    await expectPlayerFor(page, '5103.mkv');
});

test('an episode of a series plays', async ({ page }) => {
    await openVod(page);
    await page.evaluate(() => loadType('series'));
    await expect(page.locator('.vod-rail .vod-card:not(.vod-skeleton)').first()).toBeVisible();
    await press(page, KEY.ENTER);                                   // Test Series
    await expect(page.locator('#vod-episode-list .vod-ep-row')).toHaveCount(3);
    await page.locator('#vod-episode-list .vod-ep-row').first().click();
    await expectPlayerFor(page, '7001.mkv');
    // The rest of the season came along, so Next episode is offered.
    await expect(page.locator('#ctrl-next')).toBeVisible();
});

test('My List keeps the file type', async ({ page }) => {
    await openVod(page);
    await page.evaluate(() => openDetail({ stream_id: 5105, name: 'Movie 1-5', container_extension: 'mkv', __type: 'movie' }));
    await page.click('#vod-list-btn');
    const entry = await page.evaluate(() => JSON.parse(localStorage.getItem('vod_watchlist'))[0]);
    expect(entry).toMatchObject({ key: 'movie:5105', stream_id: 5105, container_extension: 'mkv' });
});

test('a title with no file type looks it up before playing', async ({ page }) => {
    await openVod(page);
    await page.evaluate(() => { openDetail({ stream_id: 5107, name: 'Movie 1-7', __type: 'movie' }); playCurrentMovie(); });
    await expectPlayerFor(page, '5107.mkv');
});

test('Continue Watching resumes with the panel\'s file type and position', async ({ page }) => {
    await openVod(page);
    await page.evaluate(() => resumePlay({ key: 'm:5109', type: 'movie', id: 5109, ext: 'mp4',
                                           name: 'Movie 1-9', icon: '', pos: 20, dur: 40, ts: Date.now() }));
    await expectPlayerFor(page, '5109.mkv');
    expect(await page.$eval('#player', v => v.currentTime)).toBeGreaterThan(19);
});

test('rails load near the screen only, not every category at once', async ({ page }) => {
    const { panelStats, resetPanel } = require('./helpers');
    await withProfile(page, xtreamProfile());
    await resetPanel(page);
    await page.goto('/pages/vod.html');
    await expect(page.locator('.vod-rail .vod-card:not(.vod-skeleton)').first()).toBeVisible();
    await page.waitForTimeout(1500);
    expect((await panelStats(page)).vodLists).toBeLessThan(12);   // 12 categories
});
