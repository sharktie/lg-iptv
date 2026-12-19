/* The polyfill bundle (dist/js/vendor/compat.js) and Net's timeouts, in a
   sandbox stripped down to what the oldest TVs have. */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sandbox } = require('./sandbox');

/* No Promise/Map/Set/fetch/AbortController and none of the typed-array
   methods hls.js needs — roughly a webOS 1/2 WebKit, a superset of webOS 3's
   gaps. */
function oldEngine() {
    const s = sandbox({
        noStorage: true,
        globals: {
            XMLHttpRequest: function () {},
            document: { documentElement: { style: {} } },
            navigator: { userAgent: 'test' }
        },
        strip: ['Promise', 'Map', 'Set', 'fetch', 'AbortController', 'AbortSignal']
    });
    s.run(`['slice','fill','indexOf','includes','map','filter','forEach','find','findIndex','join',
            'reverse','some','every','reduce','reduceRight','lastIndexOf'].forEach(function (m) {
               try { delete Object.getPrototypeOf(Uint8Array.prototype)[m]; } catch (e) {}
           });
           try { delete Object.getPrototypeOf(Uint8Array).from; } catch (e) {}`);
    s.load('dist/js/vendor/compat.js');
    return s;
}

test('the bundle supplies what old engines lack', async () => {
    const s = oldEngine();
    assert.equal(s.run('typeof Promise + typeof Map + typeof Set + typeof fetch + typeof AbortController'),
                 'functionfunctionfunctionfunctionfunction');
    assert.equal(s.run('Array.prototype.join.call(new Uint8Array([1,2,3,4]).slice(1,3))'), '2,3');
    assert.equal(s.run('new Uint8Array([1,2,3]).slice(1) instanceof Uint8Array'), true);
    assert.equal(s.run('new Uint8Array([5,6,7]).indexOf(7)'), 2);
    assert.equal(s.run('new Set(["a","b","a"]).size'), 2);
    assert.equal(s.run('Array.from(new Map([[1,"a"],[2,"b"]]).keys()).join()'), '1,2');
    assert.equal(s.run('[1,2,3].includes(2) && "abc".startsWith("a") && Object.entries({a:1}).length === 1'), true);
    assert.equal(await s.run('Promise.all([1, Promise.resolve(2)]).then(function (v) { return v[0] + v[1]; })'), 3);
});

test('Net times out even when abort() can\'t cancel the request (webOS 4/5)', async () => {
    const s = sandbox({ noStorage: true });
    s.run(`
        this.AbortController = function () { this.signal = {}; };
        this.AbortController.prototype.abort = function () {};
        this.fetch = function () { return new Promise(function () {}); };   // never answers
        this.Store = {};`);
    s.load('dist/js/core/net.js');
    const started = Date.now();
    await assert.rejects(s.run('Net.json("http://dead/", { timeout: 300 })'), err => err.timeout === true);
    assert.ok(Date.now() - started < 2000);
});

test('the webOS 5 case: native fetch, no AbortController, signal kept away from fetch', async () => {
    let sawSignal = 'unset';
    const s = sandbox({
        noStorage: true,
        globals: {
            XMLHttpRequest: function () {},
            document: { documentElement: { style: {} } },
            navigator: { userAgent: 'test' },
            Request: function () {}
        },
        strip: ['AbortController', 'AbortSignal']
    });
    // A "native" fetch that rejects foreign signals, the way Chromium 68 does.
    s.fetch = (u, init) => {
        sawSignal = init && 'signal' in init;
        return init && init.signal ? Promise.reject(new TypeError('signal is not of type AbortSignal'))
                                   : Promise.resolve({ ok: true, status: 200 });
    };
    s.load('dist/js/vendor/compat.js');
    const ctrl = s.run('new AbortController()');
    const res = await s.run('fetch')('http://x/', { signal: ctrl.signal });
    assert.equal(res.status, 200);
    assert.equal(sawSignal, false);
});
