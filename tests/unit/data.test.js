/* Config, the Xtream/M3U clients and Models — the shapes everything else reads. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sandbox } = require('./sandbox');

function app() {
    const s = sandbox();
    for (const f of ['core/store', 'core/net', 'core/config', 'data/models', 'data/xtream', 'data/m3u']) {
        s.load('dist/js/' + f + '.js');
    }
    return s;
}
const plain = v => JSON.parse(JSON.stringify(v));

test('server URLs are normalised the way people type them', () => {
    const { Config } = app();
    assert.equal(Config.normaliseServerUrl(' myhost.tv:8080/ '), 'http://myhost.tv:8080');
    assert.equal(Config.normaliseServerUrl('https://a.b'), 'https://a.b');
    assert.equal(Config.normaliseServerUrl('http://a.b:80/player_api.php?username=x'), 'http://a.b:80');
    assert.deepEqual(plain(Config.candidateUrls({ server_urls: ['https://a.b/', 'c.d'] })),
                     ['https://a.b', 'http://a.b', 'http://c.d']);
});

test('the source type follows the active profile, not a stale key', () => {
    const s = app();
    s.localStorage.setItem('iptv_profiles', JSON.stringify([{ id: 'p1', type: 'm3u', playlist_url: 'http://x/pl.m3u' }]));
    s.localStorage.setItem('iptv_source_type', JSON.stringify('xtream'));
    assert.equal(s.Config.sourceType(), 'm3u');
});

test('Xtream guide text decodes as UTF-8', () => {
    const s = app();
    assert.equal(s.xtreamDecodeEPG(Buffer.from('Café Ελληνικά', 'utf8').toString('base64')), 'Café Ελληνικά');
    assert.equal(s.xtreamDecodeEPG('Breakfast News!'), 'Breakfast News!');
});

test('M3U: commas in quoted attributes, BOM, #EXTGRP and url-tvg', () => {
    const s = app();
    const r = s.m3uParse('﻿#EXTM3U url-tvg="http://g/epg.xml,http://g/2.xml"\r\n' +
        '#EXTINF:-1 tvg-id="bbc1.uk" tvg-logo="http://l/b.png" group-title="News, UK",BBC One\r\nhttp://s/1.ts\r\n' +
        '#EXTINF:-1,Plain Channel\n#EXTGRP:Sport\nhttp://s/2.ts\n');
    assert.deepEqual(plain(r.channels.map(c => c.name)), ['BBC One', 'Plain Channel']);
    assert.deepEqual(plain(r.categories.map(c => c.category_name)), ['News, UK', 'Sport']);
    assert.equal(r.epgUrl, 'http://g/epg.xml');
    assert.deepEqual(plain(r.channels[0]), {
        stream_id: 1, name: 'BBC One', category_id: '1', stream_icon: 'http://l/b.png',
        epg_channel_id: 'bbc1.uk', _source: 'm3u', stream_url: 'http://s/1.ts'
    });
});

test('Models: every route to a movie carries its file type', () => {
    const { Models } = app();
    const row = { stream_id: 5103, name: 'Movie', stream_icon: 'p.jpg', container_extension: 'mkv', trailer: 'x', tmdb: 1 };
    const fromList = Models.movie(row);
    assert.deepEqual(plain(fromList), { __type: 'movie', stream_id: 5103, name: 'Movie', stream_icon: 'p.jpg', container_extension: 'mkv' });
    assert.deepEqual(plain(Models.fromSearchRow(Models.searchRow(row, 'movie'))), plain(fromList));
    assert.equal(Models.vodKey(fromList), 'movie:5103');
});

test('Models: series posters fall back to the first backdrop', () => {
    const { Models } = app();
    const s = Models.series({ series_id: 7, name: 'S', backdrop_path: ['a.jpg', 'b.jpg'] });
    assert.equal(s.cover, 'a.jpg');
    assert.equal(Models.poster({ backdrop_path: ['x.jpg'] }), 'x.jpg');
});

test('Models: the cached channel drops what only catch-up reads', () => {
    const { Models } = app();
    const raw = { stream_id: 1, name: 'A', category_id: 2, stream_icon: '', epg_channel_id: 'a', tv_archive: 1, tv_archive_duration: 3, junk: 1 };
    assert.deepEqual(plain(Models.channel(raw)), { stream_id: 1, name: 'A', category_id: '2', stream_icon: '', epg_channel_id: 'a', tv_archive: 1, tv_archive_duration: 3 });
    assert.deepEqual(plain(Models.cachedChannel(raw, false)), { stream_id: 1, name: 'A', category_id: '2', stream_icon: '' });
});

test('Models: a season playlist is capped and keeps each episode\'s file type', () => {
    const { Models } = app();
    const eps = Array.from({ length: 130 }, (_, i) => ({ id: String(i), episode_num: i + 1, container_extension: 'mkv' }));
    const pl = Models.playlist(eps);
    assert.equal(pl.length, 120);
    assert.deepEqual(plain(pl[0]), { id: '0', ext: 'mkv', num: 1, title: 'Episode 1', subs: { files: [], embedded: [], unknown: 0 } });
});

test('Models: the play handover is complete and survives a full store', () => {
    const s = sandbox({ quota: 900 });
    for (const f of ['core/store', 'data/models']) s.load('dist/js/' + f + '.js');
    const h = s.Models.handover({ url: 'http://h/movie/u/p/1.mkv', key: 'm:1', type: 'movie', id: 1, ext: 'mkv',
                                  name: 'Film', playlist: [{ id: 'x'.repeat(600) }], playlist_index: 0 });
    assert.match(h.token, /^[a-z0-9]+$/);
    const href = s.Models.storeHandover(h, 'player.html');
    assert.match(href, /^player\.html\?t=[a-z0-9]+&url=http%3A%2F%2Fh%2Fmovie%2Fu%2Fp%2F1\.mkv&title=Film$/);
    const stored = JSON.parse(s.localStorage.getItem('iptv_play_meta'));
    assert.equal(stored.token, h.token);
    assert.equal(stored.playlist, null, 'the playlist is dropped rather than losing the handover');
});

test('Models: a refreshed channel list is recognised when it is the cached one again', () => {
    const { Models } = app();
    const raw = [
        { stream_id: 1, name: 'One', category_id: 2, stream_icon: 'http://i/1.png', epg_channel_id: 'one.uk', tv_archive: 1, added: '1' },
        { stream_id: 2, name: 'Two', category_id: '2', stream_icon: '', epg_channel_id: '' }
    ];
    const fresh = raw.map(r => Models.channel(r));
    const cached = JSON.parse(JSON.stringify(raw.map(r => Models.cachedChannel(r))));   // as read back from storage
    assert.equal(Models.sameChannels(cached, fresh), true, 'fields the cache drops do not count');

    const noEpg = JSON.parse(JSON.stringify(raw.map(r => Models.cachedChannel(r, false))));
    assert.equal(Models.sameChannels(noEpg, raw.map(r => Models.channel(Object.assign({}, r, { epg_channel_id: 'x' })))), true,
                 'nor does the XMLTV id when the cache had no room for it');

    for (const change of [{ name: 'One HD' }, { stream_icon: 'http://i/1b.png' }, { category_id: 3 }, { stream_id: 9 }, { epg_channel_id: 'one2.uk' }]) {
        const changed = raw.map((r, i) => Models.channel(i === 0 ? Object.assign({}, r, change) : r));
        assert.equal(Models.sameChannels(cached, changed), false, JSON.stringify(change));
    }
    assert.equal(Models.sameChannels(cached, fresh.slice().reverse()), false, 'order is the numbering');
    assert.equal(Models.sameChannels(cached, fresh.slice(1)), false);
    assert.equal(Models.sameChannels(null, fresh), false);
});
