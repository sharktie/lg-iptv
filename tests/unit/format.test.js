/* core/dom.js — clock and date labels (Dom.time, Dom.day). */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sandbox } = require('./sandbox');

const TIME = JSON.stringify({ hour: '2-digit', minute: '2-digit' });
const DAY = JSON.stringify({ weekday: 'short', day: 'numeric', month: 'short' });
const TIMES = [0, Date.UTC(2026, 11, 19, 9, 5), Date.UTC(2026, 11, 19, 23, 59), Date.UTC(2027, 5, 1, 12, 30)];

function dom(opts) {
    const s = sandbox(opts);
    s.load('dist/js/core/dom.js');
    return s;
}

test('labels read exactly as the toLocale calls they replace', () => {
    const s = dom();
    for (const ms of TIMES) {
        assert.equal(s.Dom.time(ms), s.run('new Date(' + ms + ').toLocaleTimeString([], ' + TIME + ')'));
        assert.equal(s.Dom.day(ms), s.run('new Date(' + ms + ').toLocaleDateString([], ' + DAY + ')'));
    }
    // A bad guide timestamp still reads "Invalid Date" rather than throwing.
    assert.equal(s.Dom.time(NaN), s.run('new Date(NaN).toLocaleTimeString([], ' + TIME + ')'));
});

test('each format is built once, however many labels are drawn', () => {
    const s = sandbox();
    s.run('var made = 0, RealDTF = Intl.DateTimeFormat;' +
          'Intl.DateTimeFormat = function (l, o) { made++; return new RealDTF(l, o); };');
    s.load('dist/js/core/dom.js');
    for (let i = 0; i < 200; i++) { s.Dom.time(i * 60000); s.Dom.day(i * 86400000); }
    assert.equal(s.run('made'), 2);
});

test('without Intl (webOS 1/2) the plain call is used', () => {
    const s = dom({ strip: ['Intl'] });
    assert.equal(s.run('typeof Intl'), 'undefined');
    for (const ms of TIMES) {
        assert.equal(s.Dom.time(ms), s.run('new Date(' + ms + ').toLocaleTimeString([], ' + TIME + ')'));
        assert.equal(s.Dom.day(ms), s.run('new Date(' + ms + ').toLocaleDateString([], ' + DAY + ')'));
    }
});
