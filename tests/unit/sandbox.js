/* A browser-ish sandbox for the unit tests: loads the BUILT scripts from dist/
 * (what the TV actually runs) into a fresh context with a localStorage that
 * enforces a quota, so storage-full behaviour can be tested. */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');

function localStorageWithQuota(quotaChars) {
    const m = new Map();
    const used = () => { let n = 0; for (const [k, v] of m) n += k.length + v.length; return n; };
    return {
        get length() { return m.size; },
        key(i) { const k = Array.from(m.keys())[i]; return k === undefined ? null : k; },
        getItem(k) { return m.has(k) ? m.get(k) : null; },
        setItem(k, v) {
            v = String(v);
            const prev = m.get(k);
            m.delete(k);
            if (used() + k.length + v.length > quotaChars) {
                if (prev !== undefined) m.set(k, prev);
                const e = new Error('QuotaExceededError');
                e.name = 'QuotaExceededError';
                throw e;
            }
            m.set(k, v);
        },
        removeItem(k) { m.delete(k); },
        clear() { m.clear(); }
    };
}

/* `globals` are added before any script runs; `strip` lists global names to
   delete first (e.g. ['Promise', 'Map']) to imitate an old engine. */
function sandbox(opts) {
    opts = opts || {};
    const g = {
        console, setTimeout, clearTimeout, setInterval, clearInterval,
        escape, unescape, encodeURIComponent, decodeURIComponent,
        atob: s => Buffer.from(s, 'base64').toString('binary'),
        location: { protocol: 'file:', pathname: '/index.html', search: '' }
    };
    Object.assign(g, opts.globals || {});
    const ctx = vm.createContext(g);
    vm.runInContext('var window = this; var self = this;', ctx);
    for (const name of opts.strip || []) vm.runInContext('delete this.' + name, ctx);
    if (!opts.noStorage) ctx.localStorage = localStorageWithQuota(opts.quota || 5e6);
    ctx.load = rel => vm.runInContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx, { filename: rel });
    ctx.run = code => vm.runInContext(code, ctx);
    return ctx;
}

module.exports = { sandbox, ROOT };
