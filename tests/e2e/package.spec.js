/* The .ipk holds only the files tools/package-files.js lists. Here the app is
   served through that list (/__ipk/ in tests/server.js) and every screen and
   page is opened; the server records anything the app asks for there that the
   package would not have. A file left out of the list fails here, not on a TV:
   some would fail quietly there — VOD search falls back to the main thread
   when its worker's file is missing. */
'use strict';

const { test, expect, seed, withProfile, xtreamProfile, press, KEY, expectPlaying, resetPanel, panelStats } = require('./helpers');

const IPK = '/__ipk/';
const webOS = chromium => 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) ' +
                          'Chrome/' + chromium + '.0.0.0 Safari/537.36 WebAppManager';

/* What the app asked the package for, failing on anything it doesn't hold. */
async function fromPackage(page) {
    const s = await panelStats(page);
    expect(s.ipkMissing, 'asked for, but not in the package').toEqual([]);
    return s.ipkServed;
}

test('Home, the screens, search, the player and Settings find every file in the package', async ({ page }) => {
    await withProfile(page, xtreamProfile());
    /* HLS first (Settings → Player), so the channel needs hls.js: this
       browser would otherwise play the stream natively, as a TV can. */
    await page.evaluate(() => localStorage.setItem('iptv_default_player', 'hls'));
    await resetPanel(page);
    await page.goto(IPK + 'index.html');
    await expect(page.locator('#tile-livetv')).toHaveClass(/tv-focus-visible/);

    await press(page, KEY.ENTER);                                   // Live TV
    await expect(page.locator('#status')).toHaveText(/\d+ channels/);
    await press(page, KEY.ENTER);                                   // a channel, through hls.js
    await expectPlaying(page);
    await page.evaluate(() => localStorage.removeItem('iptv_default_player'));
    await press(page, KEY.BACK);
    await expect(page.locator('#home')).toBeVisible();

    await press(page, KEY.RIGHT);
    await press(page, KEY.ENTER);                                   // VOD
    await expect(page.locator('.vod-rail .vod-card:not(.vod-skeleton)').first()).toBeVisible();
    await page.evaluate(() => openSearch());                       // the search worker
    await page.fill('#vod-search-input', 'movie 1-3');
    await expect(page.locator('#vod-search-grid .vod-card')).toHaveCount(1);
    await press(page, KEY.DOWN);
    await press(page, KEY.ENTER);                                   // detail
    await expect(page.locator('#vod-detail')).toBeVisible();
    await press(page, KEY.ENTER);                                   // Play: the player, a screen of this page
    await expectPlaying(page, '.vp-wrap #player');
    await press(page, KEY.BACK);
    await expect(page.locator('#vod-detail')).toBeVisible();

    await page.goto(IPK + 'index.html#catchup');
    await page.reload();                                            // a hash change alone isn't a load
    await expect(page.locator('#cu-status')).toHaveText('24 channels');

    await page.goto(IPK + 'pages/settings.html');
    await expect(page.locator('#settings-body')).toBeVisible();

    const served = await fromPackage(page);
    for (const f of ['dist/bundles/screen-livetv.js', 'assets/hls.min.js', 'dist/bundles/screen-vod.js',
                     'dist/js/vod-search-worker.js', 'dist/js/data/models.js', 'dist/bundles/screen-player.js',
                     'dist/bundles/screen-catchup.js', 'pages/settings.html', 'assets/qrcode.js']) {
        expect(served, 'never asked for ' + f + ': the walk above missed a path').toContain(f);
    }
});

test('the screens as pages of their own ("load each time") find every file in the package', async ({ page }) => {
    const profile = xtreamProfile();
    await seed(page, { iptv_profiles: [profile], iptv_active_profile: profile.id, iptv_keep_screens: 0 });
    await resetPanel(page);
    for (const [p, ready] of [['pages/livetv.html', '.tl-row'], ['pages/vod.html', '.vod-card:not(.vod-skeleton)'],
                              ['pages/catchup.html', '#cu-status'], ['pages/player.html', '#player-msg']]) {
        await page.goto(IPK + p);
        await expect(page.locator(ready).first()).toBeVisible();
    }
    const served = await fromPackage(page);
    for (const f of ['dist/css/multiview.css', 'pages/player.html', 'dist/bundles/player.js']) expect(served).toContain(f);
});

test.describe('webOS 3 (Chromium 38)', () => {
    test.use({ userAgent: webOS(38) });

    test('the polyfill bundle is in the package', async ({ page }) => {
        await withProfile(page, xtreamProfile());
        await resetPanel(page);
        await page.goto(IPK + 'index.html');
        await expect(page.locator('#tile-livetv')).toBeVisible();
        expect(await page.evaluate(() => Platform.polyfills)).toBe(true);
        expect(await fromPackage(page)).toContain('dist/js/vendor/compat.js');
    });
});
