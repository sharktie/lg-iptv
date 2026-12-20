/* index.html as one page (js/shell.js): Home, Live TV, VOD and Catch-up are
   screens of it. A screen opens once and is then kept; only the one in front
   is visible and takes keys; the player and Settings are still pages. */
'use strict';

const { test, expect, seed, withProfile, xtreamProfile, m3uProfile, press, KEY, expectPlaying, resetPanel, panelStats } = require('./helpers');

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

/* The player is a screen of the page too: opened with the title in its
   address, as the page was, and BACK goes to the screen it came from, as that
   was left. Its video is its own — Live TV's #player may be in the page too,
   and ahead of it — so these look inside .vp-wrap. */
const FILM = '.vp-wrap #player';

async function playFirstFilm(page) {                                // from Home
    await press(page, KEY.RIGHT);
    await press(page, KEY.ENTER);                                   // VOD
    await expect(firstCard(page)).toBeVisible();
    await press(page, KEY.RIGHT);
    await press(page, KEY.ENTER);                                   // Movie 1-1's detail
    await expect(page.locator('#vod-detail')).toBeVisible();
    await press(page, KEY.ENTER);                                   // Play
}
const filmSrc = page => page.$eval(FILM, v => decodeURIComponent(v.currentSrc || v.getAttribute('src') || ''));
/* The player is on screen — up to 2 s after OK, while VOD looks for subtitles
   files — and playing. */
async function expectFilm(page) {
    await expect(page.locator('.vp-wrap')).toBeVisible({ timeout: 15000 });
    await expectPlaying(page, FILM);
}

test('the player is a screen too: BACK goes to the film it played, which plays again', async ({ page }) => {
    await home(page);
    await playFirstFilm(page);
    await expectFilm(page);
    expect(await filmSrc(page)).toContain('/5101.mkv');
    await expect(page.locator('#vod-detail')).toBeHidden();
    expect(page.url()).toMatch(/\/index\.html#vod$/);                // not #player: reloaded, the app opens VOD
    expect(await samePage(page)).toBe(true);
    await page.evaluate(() => Store.set('vod_progress', { 'm:5101': {   // as if watched for two minutes
        key: 'm:5101', type: 'movie', id: 5101, ext: 'mkv', name: 'Movie 1-1', icon: '', pos: 120, dur: 600, ts: Date.now() } }));

    await press(page, KEY.BACK);
    await expect(page.locator('#vod-detail')).toBeVisible();        // where it was left…
    await expect(page.locator('#vod-play-label')).toHaveText('Resume');   // …with what the player saved
    expect(await page.$eval(FILM, v => v.paused && !v.getAttribute('src'))).toBe(true);   // the decoder handed back
    await expect(page.locator('.vp-wrap')).toBeHidden();

    await press(page, KEY.ENTER);                                   // Resume: a second play from the same detail
    await expectFilm(page);
    expect(await page.locator('#skip-pill, #player-note').count()).toBeLessThan(2);
    await press(page, KEY.BACK);
    await expect(page.locator('#vod-detail')).toBeVisible();
    await press(page, KEY.BACK);                                    // detail → rails: Continue Watching now leads
    await expect(page.locator('.vod-rail').first().locator('.vod-rail-title')).toContainText('Continue Watching');
    await press(page, KEY.BACK);                                    // rails → sidebar
    await press(page, KEY.BACK);                                    // → Home, in this page
    await expect(page.locator('#home')).toBeVisible();
    expect(page.url()).toMatch(/\/index\.html$/);
    expect(await samePage(page)).toBe(true);
});

test('Live TV and the player each play on their own video, whichever opened first', async ({ page }) => {
    await home(page);
    await playFirstFilm(page);                                      // the player's code first, before Live TV's
    await expectFilm(page);
    await press(page, KEY.BACK);
    await press(page, KEY.BACK);
    await press(page, KEY.BACK);
    await press(page, KEY.BACK);
    await expect(page.locator('#home')).toBeVisible();
    await press(page, KEY.LEFT);
    await press(page, KEY.ENTER);                                   // Live TV
    await expect(page.locator('#status')).toHaveText(/\d+ channels/);
    await press(page, KEY.ENTER);                                   // a channel
    await expectPlaying(page);                                      // #player: Live TV's, the first in the page
    expect(await page.$eval('#player', v => !v.closest('.vp-wrap'))).toBe(true);
    await expect(page.locator('#pip-wrap:not(.vp-wrap) #player-msg')).toBeHidden();

    await press(page, KEY.BACK);                                    // Home
    await playFirstFilm(page);
    await expectFilm(page);
    expect(await page.$eval('#player', v => v.paused)).toBe(true);  // Live TV's, still stopped
    await press(page, KEY.BACK);
    await press(page, KEY.BACK);
    await press(page, KEY.BACK);
    await press(page, KEY.BACK);
    await press(page, KEY.LEFT);
    await press(page, KEY.ENTER);                                   // Live TV, playing its channel again
    await expectPlaying(page);
    expect(await page.$eval(FILM, v => v.paused)).toBe(true);
    expect(await samePage(page)).toBe(true);
});

test('Next episode plays on in the player, and BACK still goes to the series', async ({ page }) => {
    await home(page);
    await press(page, KEY.RIGHT);
    await press(page, KEY.ENTER);                                   // VOD
    await expect(firstCard(page)).toBeVisible();
    await page.evaluate(() => loadType('series'));
    await expect(firstCard(page)).toBeVisible();
    await press(page, KEY.RIGHT);
    await press(page, KEY.ENTER);                                   // Test Series
    await expect(page.locator('#vod-episode-list .vod-ep-row')).toHaveCount(3);
    await page.locator('#vod-episode-list .vod-ep-row').first().click();
    await expectFilm(page);
    expect(await filmSrc(page)).toContain('/7001.mkv');
    await expect(page.locator('#ctrl-next')).toBeVisible();
    await page.click('#ctrl-next');
    await expect.poll(() => filmSrc(page)).toContain('/7002.mkv');
    await expectFilm(page);
    await expect(page.locator('#player-title')).toContainText('Episode 2');
    await press(page, KEY.BACK);
    await expect(page.locator('#vod-episode-list .vod-ep-row')).toHaveCount(3);
    await expect(page.locator('.vp-wrap')).toBeHidden();
    expect(await samePage(page)).toBe(true);
});

test('a programme played from Catch-up goes BACK to Catch-up as it was', async ({ page }) => {
    await withProfile(page, xtreamProfile());
    await page.goto('/index.html#catchup');
    await page.reload();                                            // a hash change alone isn't a load
    await expect(page.locator('#cu-status')).toHaveText('24 channels');
    await page.locator('.cu-section-hdr', { hasText: 'News, UK' }).click();
    await page.locator('.cu-ch-row').first().click();
    await expect(page.locator('#cu-programme-list')).toContainText('Show 0 on 1000');
    await page.evaluate(() => { window.__samePage = true; });
    await page.locator('.cu-prog-row').first().click();
    await expect(page.locator('.vp-wrap')).toBeVisible();
    await expect(page.locator('#player-title')).toContainText('Show 0 on 1000');
    await expect(page.locator('#cu-programme-list')).toBeHidden();
    await press(page, KEY.BACK);
    await expect(page.locator('#cu-programme-list')).toContainText('Show 0 on 1000');
    await expect(page.locator('.vp-wrap')).toBeHidden();
    expect(page.url()).toMatch(/#catchup$/);
    await page.locator('.cu-prog-row').first().click();             // and again
    await expect(page.locator('.vp-wrap')).toBeVisible();
    expect(await samePage(page)).toBe(true);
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

/* A list saved days ago is shown by Live TV while it is refreshed. Home's
   prefetch replaces it — and used to delete it first (a cache read past its
   lifetime evicts), so a failed download left nothing to show. */
test("Home's prefetch failing leaves a list saved days ago for Live TV", async ({ page }) => {
    await withProfile(page, xtreamProfile());
    await page.goto('/pages/livetv.html');
    await expect(page.locator('#status')).toHaveText('120 channels');
    await page.evaluate(() => {
        const e = JSON.parse(localStorage.getItem('iptv_ch_v2'));
        e.ts -= 2 * 24 * 3600e3;
        localStorage.setItem('iptv_ch_v2', JSON.stringify(e));
    });
    let tries = 0;
    await page.route(/action=get_live_streams/, route => { tries++; return route.abort(); });
    await page.goto('/index.html');
    await expect(page.locator('#tile-livetv')).toHaveClass(/tv-focus-visible/);
    await expect.poll(() => tries, { timeout: 10000 }).toBeGreaterThan(0);        // the prefetch tried
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => !!localStorage.getItem('iptv_ch_v2'))).toBe(true);
    await press(page, KEY.ENTER);
    await expect(page.locator('#channel-list .tl-row').first()).toBeVisible();
    await expect(page.locator('#status')).toHaveText('120 channels (cached)');
});

/* Live TV is loaded behind Home once the remote has been still for a moment
   (js/prewarm.js), so opening it only has to show it. Until it is opened it
   downloads nothing: not its list, not the guide. */
const behindHome = page => page.evaluate(() => !!(window.Shell && Shell.loaded('livetv')));
const timings = page => page.evaluate(() => Object.keys(Store.get(UIScale.TIMING_KEY, null) || {}));

test('Live TV loads behind a still Home, downloads nothing until opened, then opens at once', async ({ page }) => {
    await withProfile(page, xtreamProfile());
    await page.goto('/pages/livetv.html');                         // a list saved…
    await expect(page.locator('#status')).toHaveText('120 channels');
    await page.goto('/appinfo.json');                               // that page's guide downloads stop here
    await page.evaluate(() => {                                     // …half an hour ago: refreshed once opened
        const e = JSON.parse(localStorage.getItem('iptv_ch_v2'));
        e.ts -= 30 * 60e3;
        localStorage.setItem('iptv_ch_v2', JSON.stringify(e));
        Object.keys(localStorage).filter(k => k.indexOf('iptv_epg_v2') === 0).forEach(k => localStorage.removeItem(k));
        localStorage.removeItem('iptv_page_timings');                 // UIScale.TIMING_KEY
    });
    await resetPanel(page);
    await page.goto('/index.html');                                 // not home(): that empties storage
    await expect(page.locator('#tile-livetv')).toHaveClass(/tv-focus-visible/);
    await page.evaluate(() => { window.__samePage = true; });
    await expect.poll(() => behindHome(page), { timeout: 10000 }).toBe(true);
    await expect(page.locator('#channel-list .tl-row').first()).toBeAttached();   // drawn, out of sight
    await expect(page.locator('#channel-list')).toBeHidden();
    await expect(page.locator('#home')).toBeVisible();
    await page.waitForTimeout(1500);
    let stats = await panelStats(page);
    expect([stats.liveLists, stats.epg, stats.logins]).toEqual([0, 0, 0]);

    await press(page, KEY.ENTER);
    await expect(page.locator('.tl-row[data-sid="1000"] .tl-col1')).toHaveClass(/tv-focus-visible/);
    await expect(page.locator('#status')).toHaveText('120 channels');          // refreshed behind it
    await expect.poll(async () => (await panelStats(page)).epg).toBeGreaterThan(0);   // the guide, now
    stats = await panelStats(page);
    expect(stats.liveLists).toBe(1);
    expect(await timings(page)).toContain('#livetv loaded behind Home');
    await press(page, KEY.ENTER);
    await expectPlaying(page);
    expect(await samePage(page)).toBe(true);
});

test("Live TV loaded behind Home before anything was saved uses the list Home's prefetch saved", async ({ page }) => {
    await home(page);
    await expect.poll(() => behindHome(page), { timeout: 10000 }).toBe(true);
    await expect(page.locator('#channel-list')).toBeAttached();
    await expect.poll(() => page.evaluate(() => !!localStorage.getItem('iptv_ch_v2')), { timeout: 10000 }).toBe(true);
    await press(page, KEY.RIGHT);                                   // Home still has the keys…
    await expect(page.locator('#tile-livetv')).not.toHaveClass(/tv-focus-visible/);
    await press(page, KEY.LEFT);
    await expect(page.locator('#tile-livetv')).toHaveClass(/tv-focus-visible/);
    await press(page, KEY.ENTER);                                   // …and the tile opens Live TV
    await expect(page.locator('#status')).toHaveText('120 channels');
    await expect(page.locator('.tl-row[data-sid="1000"] .tl-col1')).toHaveClass(/tv-focus-visible/);
    await page.waitForTimeout(800);
    expect((await panelStats(page)).liveLists).toBe(1);             // the prefetch's download only
});

test('Live TV is not loaded behind Home while the remote is in use', async ({ page }) => {
    await home(page);
    for (let i = 0; i < 8; i++) {                                   // ~3.5 s of moving between tiles
        await press(page, i % 2 ? KEY.LEFT : KEY.RIGHT);
        await page.waitForTimeout(320);
    }
    expect(await behindHome(page)).toBe(false);
    await expect.poll(() => behindHome(page), { timeout: 8000 }).toBe(true);   // then still for 2.5 s
});

test('Live TV opened while it is still loading behind Home', async ({ page }) => {
    let release;
    const held = new Promise(r => { release = r; });
    await page.route(/\/bundles\/livetv\.js/, async route => { await held; await route.continue(); });
    await home(page);
    await expect(page.locator('#channel-list')).toBeAttached({ timeout: 10000 });   // its page is in, its code isn't
    await press(page, KEY.ENTER);
    await expect(page.locator('#channel-list-wrap')).toBeVisible();
    release();
    await expect(page.locator('#status')).toHaveText('120 channels');
    await expect(page.locator('.tl-row[data-sid="1000"] .tl-col1')).toHaveClass(/tv-focus-visible/);
    await press(page, KEY.ENTER);
    await expectPlaying(page);
    expect(await timings(page)).toContain('#livetv');
    await press(page, KEY.BACK);
    await expect(page.locator('#home')).toBeVisible();
    await press(page, KEY.ENTER);
    await expect(page.locator('#channel-list')).toBeVisible();
    expect(await timings(page)).not.toContain('#livetv loaded behind Home');
});

test('an M3U playlist is not downloaded behind Home', async ({ page }) => {
    await withProfile(page, m3uProfile());
    await resetPanel(page);
    await page.goto('/index.html');
    await expect.poll(() => behindHome(page), { timeout: 10000 }).toBe(true);
    await page.waitForTimeout(2500);
    expect((await panelStats(page)).playlists).toBe(0);
    await press(page, KEY.ENTER);
    await expect(page.locator('#channel-list .tl-row').first()).toBeVisible();
    await expect(page.locator('#status')).toHaveText(/^\d+ channels$/);
    expect((await panelStats(page)).playlists).toBe(1);
});

test('nothing is loaded behind Home with Screens set to "load each time"', async ({ page }) => {
    const profile = xtreamProfile();
    await seed(page, { iptv_profiles: [profile], iptv_active_profile: profile.id, iptv_keep_screens: 0 });
    await page.goto('/index.html');
    await page.waitForTimeout(4000);
    await expect(page.locator('#channel-list')).toHaveCount(0);
});
