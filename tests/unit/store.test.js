/* core/store.js — the ~5 MB localStorage quota is the binding constraint on a
   TV, and a full store used to make every later write fail silently. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sandbox } = require('./sandbox');

function store(quota) {
    const s = sandbox({ quota });
    s.load('dist/js/core/store.js');
    return s;
}
/* Objects made inside the sandbox belong to another realm; compare as JSON. */
const plain = v => JSON.parse(JSON.stringify(v));
const entry = (ageMs, size, fill) => JSON.stringify({ ts: Date.now() - ageMs, data: (fill || 'x').repeat(size) });

test('a cache write that hits the quota evicts stale and cheaper caches first', () => {
    const s = store(2000);
    s.Store.set('iptv_profiles', [{ id: 'a' }]);
    s.localStorage.setItem('vod_content_x_movie_1', entry(1000, 600));
    s.localStorage.setItem('iptv_epg_v2:xt:1', entry(500, 600));
    s.localStorage.setItem('vod_content_x_movie_2', entry(8 * 24 * 3600e3, 300));   // past the week lists are kept
    assert.equal(s.Store.cacheSet('iptv_ch_v2', 'd'.repeat(900)), true);
    assert.equal(s.localStorage.getItem('vod_content_x_movie_2'), null, 'stale entry goes first');
    assert.deepEqual(plain(s.Store.get('iptv_profiles')), [{ id: 'a' }], 'user data is never evicted');
});

test('an oversized guide cannot push out the channel list', () => {
    const s = store(2000);
    s.Store.cacheSet('iptv_ch_v2', 'd'.repeat(900));
    assert.equal(s.Store.cacheSet('iptv_epg_v2:xt:2', 'e'.repeat(1500)), false);
    assert.ok(s.localStorage.getItem('iptv_ch_v2'));
});

test('user data may evict any cache to land', () => {
    const s = store(2000);
    s.Store.cacheSet('iptv_ch_v2', 'd'.repeat(1200));
    assert.equal(s.Store.set('vod_progress', { x: 'f'.repeat(900) }), true);
});

test('sweep drops caches past any TTL; clearCaches keeps user data', () => {
    const s = store(1e6);
    s.localStorage.setItem('iptv_m3u_v2:abc', JSON.stringify({ ts: 1, channels: [] }));
    s.localStorage.setItem('cu_channels_xt:1', entry(1000, 10));
    s.Store.set('vod_watchlist', [1]);
    assert.equal(s.Store.sweep(), 1);
    assert.equal(s.Store.clearCaches(), 1);
    assert.deepEqual(plain(s.Store.get('vod_watchlist')), [1]);
});

test('cacheGet honours the TTL', () => {
    const s = store(1e6);
    s.localStorage.setItem('iptv_cat_v2', entry(10 * 60e3, 1));
    assert.equal(s.Store.cacheGet('iptv_cat_v2', 5 * 60e3), null);
    s.localStorage.setItem('iptv_cat_v2', entry(1000, 1));
    assert.equal(s.Store.cacheGet('iptv_cat_v2', 5 * 60e3), 'x');
});

test('cacheEntry gives the data with its age; cacheTouch restarts the age and leaves the data', () => {
    const s = store(1e6);
    s.localStorage.setItem('iptv_ch_v2', entry(30 * 60e3, 50, 'c'));
    const e = s.Store.cacheEntry('iptv_ch_v2', 4 * 3600e3);
    assert.ok(Date.now() - e.ts >= 30 * 60e3);
    assert.equal(e.data, 'c'.repeat(50));
    assert.equal(s.Store.cacheTouch('iptv_ch_v2'), true);
    const after = JSON.parse(s.localStorage.getItem('iptv_ch_v2'));
    assert.ok(Date.now() - after.ts < 5000, 'age restarted');
    assert.equal(after.data, 'c'.repeat(50), 'data as it was');
    assert.equal(s.Store.cacheEntry('iptv_ch_v2', 1000).data, 'c'.repeat(50), 'and young again');
});

test('cacheTouch leaves anything it does not recognise as a cache entry alone', () => {
    const s = store(1e6);
    assert.equal(s.Store.cacheTouch('iptv_ch_v2'), false);
    s.localStorage.setItem('iptv_ch_v2', '{"data":[1],"ts":5}');
    assert.equal(s.Store.cacheTouch('iptv_ch_v2'), false);
    assert.equal(s.localStorage.getItem('iptv_ch_v2'), '{"data":[1],"ts":5}');
});

/* Lists are shown straight away and refreshed behind, so a saved one is worth
   a week; guide data is worth a day. */
test('the sweep keeps a saved list for a week and guide data for a day', () => {
    const s = store(1e6);
    const day = 24 * 3600e3;
    s.localStorage.setItem('iptv_ch_v2', entry(3 * day, 10));
    s.localStorage.setItem('vod_cats_movie_x', entry(6 * day, 10));
    s.localStorage.setItem('vod_content_x_movie_1', entry(8 * day, 10));
    s.localStorage.setItem('iptv_epg_v2:xt:1', entry(27 * 3600e3, 10));
    s.localStorage.setItem('iptv_epg_v2:xt:2', entry(2 * 3600e3, 10));
    s.Store.set('iptv_profiles', [{ id: 'a' }]);
    assert.equal(s.Store.sweep(), 2);
    for (const k of ['iptv_ch_v2', 'vod_cats_movie_x', 'iptv_epg_v2:xt:2', 'iptv_profiles']) assert.ok(s.localStorage.getItem(k), k);
    for (const k of ['vod_content_x_movie_1', 'iptv_epg_v2:xt:1']) assert.equal(s.localStorage.getItem(k), null, k);
});

test('a channel list saved days ago still cannot be pushed out by a guide', () => {
    const s = store(2000);
    s.localStorage.setItem('iptv_ch_v2', entry(3 * 24 * 3600e3, 900));
    assert.equal(s.Store.cacheSet('iptv_epg_v2:xt:2', 'e'.repeat(1500)), false);
    assert.ok(s.localStorage.getItem('iptv_ch_v2'));
});

test('cacheTs and cacheAge read the age without parsing or evicting', () => {
    const s = store(1e6);
    assert.equal(s.Store.cacheTs('iptv_ch_v2'), 0);
    assert.equal(s.Store.cacheAge('iptv_ch_v2'), -1);
    s.localStorage.setItem('iptv_ch_v2', entry(30 * 24 * 3600e3, 10));      // older than anything is kept
    assert.ok(Math.abs(s.Store.cacheAge('iptv_ch_v2') - 30 * 24 * 3600e3) < 5000);
    assert.ok(s.Store.cacheTs('iptv_ch_v2') > 0);
    assert.ok(s.localStorage.getItem('iptv_ch_v2'), 'still there');
});
