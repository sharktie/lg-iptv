/* livetv/epg.js — XMLTV parsing and matching. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sandbox } = require('./sandbox');

function epg() {
    const s = sandbox();
    for (const f of ['core/store', 'core/config', 'data/xtream']) s.load('dist/js/' + f + '.js');
    s.run('var epgCache = {}; var allChannels = [];');
    s.load('dist/js/livetv/epg.js');
    return s;
}

test('XMLTV dates honour their UTC offset', () => {
    const s = epg();
    assert.equal(s.parseXMLTVDate('20240101203000 +0100'), Date.UTC(2024, 0, 1, 19, 30, 0));
    assert.equal(s.parseXMLTVDate('20240101203000 -0500'), Date.UTC(2024, 0, 2, 1, 30, 0));
    assert.equal(s.parseXMLTVDate('20240101203000'), Date.UTC(2024, 0, 1, 20, 30, 0));
});

test('XMLTV programmes: entities decoded, kept to the timeline window', () => {
    const s = epg();
    const now = Date.UTC(2024, 0, 1, 12, 0, 0);
    const xml = '<?xml version="1.0"?><tv><channel id="BBCOne.uk"><display-name>BBC One</display-name></channel>' +
        '<programme start="20240101110000 +0000" stop="20240101123000 +0000" channel="BBCOne.uk">' +
        '<title lang="en">News &amp; Weather</title><desc>Café &#233; &#x1F600;</desc></programme>' +
        '<programme start="20231230110000 +0000" stop="20231230120000 +0000" channel="BBCOne.uk"><title>Old</title></programme></tv>';
    const p = s.parseXMLTV(xml, now - 3 * 3600e3, now + 30 * 3600e3);
    const list = p.programmes['BBCOne.uk'];
    assert.equal(list.length, 1);
    assert.equal(list[0].title, 'News & Weather');
    assert.equal(list[0].description, 'Café é \u{1F600}');
    assert.equal(s.epgTitle(list[0]), 'News & Weather', 'XMLTV titles are not base64-decoded');
});

test('XMLTV matches channels by tvg-id case-insensitively, then by name', () => {
    const s = epg();
    s.run(`
        xmltvCache = { matchField: 'tvg-id',
            channelMap: { 'BBCOne.uk': 'BBC One', 'ITV.uk': 'ITV' },
            programmes: { 'BBCOne.uk': [{ title: 'a', _plain: 1 }], 'ITV.uk': [{ title: 'b', _plain: 1 }] } };
        allChannels = [{ stream_id: 1, name: 'x', epg_channel_id: 'bbcone.UK' }, { stream_id: 2, name: 'itv', epg_channel_id: '' }];
        mergeXMLTVIntoEpgCache();`);
    assert.equal(s.run('epgCache["1"][0].title'), 'a');
    assert.equal(s.run('epgCache["2"][0].title'), 'b');
});
