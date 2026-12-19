/* Shared setup for the end-to-end tests. */
'use strict';

const { test: base, expect } = require('@playwright/test');
const { PANEL, USER, PASS, FROZEN_ID } = require('../server.js');

const KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 461, RED: 403, GREEN: 404 };

const xtreamProfile = (extra) => Object.assign({
    id: 'p1', name: 'Test panel', type: 'xtream', username: USER, password: PASS,
    server_urls: [PANEL], playlist_url: '', epg_url: '', epg_match: 'tvg-id'
}, extra || {});

const m3uProfile = (extra) => Object.assign({
    id: 'p2', name: 'Test playlist', type: 'm3u', username: '', password: '', server_urls: [],
    playlist_url: PANEL + '/playlist.m3u', epg_url: '', epg_match: 'tvg-id'
}, extra || {});

/* Every test fails if any page it visited threw — whether the browser saw it
   (pageerror) or the app's own error log (assets/boot.js) recorded it. A TV
   has no console, so an error that stays silent here would stay silent there. */
const test = base.extend({
    page: async ({ page }, use) => {
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        await use(page);
        let logged = [];
        try {
            logged = await page.evaluate(() => (window.ErrorLog ? window.ErrorLog.list() : []).map(e => e.msg + ' @' + e.at));
        } catch (_) { /* page already closed */ }
        expect([...errors, ...logged], 'script errors on the page').toEqual([]);
    }
});

/* Seed localStorage before the app's first script reads it. */
async function seed(page, items) {
    await page.goto('/index.html');
    await page.evaluate(data => {
        localStorage.clear();
        for (const k of Object.keys(data)) localStorage.setItem(k, JSON.stringify(data[k]));
    }, items);
}

async function withProfile(page, profile) {
    await seed(page, { iptv_profiles: [profile], iptv_active_profile: profile.id });
}

/* Remote keys, as the TV delivers them: keydown on window. */
async function press(page, keyCode, times) {
    for (let i = 0; i < (times || 1); i++) {
        await page.evaluate(kc => window.dispatchEvent(new KeyboardEvent('keydown', { keyCode: kc, bubbles: true })), keyCode);
        await page.waitForTimeout(120);
    }
}

/* webOS 3 is Chromium 38, whose flexbox predates two later changes, and the
   stylesheets have to work under both. This puts the current page under the
   old rules, as far as a modern engine can be made to follow them:
     - no automatic minimum size for flex items (Chromium 44+): items shrink
       below their content instead of overflowing. Modelled by a zero-specificity
       min-width/min-height:0, which any explicit value in the app still beats.
     - `flex: 1` parses as `1 1 0px` (0% only from Chromium 39), and a 0px basis
       in a column with a max-height is sized at 0, not at its content.
     - no flex gap: the html.no-flex-gap margin fallback takes over.
   Settings → webOS 3 showed only its header and tabs because of the second. */
async function emulateOldFlexbox(page) {
    await page.evaluate(() => {
        document.documentElement.classList.add('no-flex-gap');
        const st = document.createElement('style');
        st.textContent = '*{min-width:0;min-height:0}' +
                         '*{gap:0!important;row-gap:0!important;column-gap:0!important}';
        document.head.appendChild(st);
        window.__oldFlexBasis = () => {
            for (const el of document.querySelectorAll('body *')) {
                const ps = getComputedStyle(el.parentElement);
                if (/flex/.test(ps.display) && /column/.test(ps.flexDirection) && ps.maxHeight !== 'none' &&
                    getComputedStyle(el).flexBasis === '0%') el.style.flexBasis = '0px';
            }
        };
        window.__oldFlexBasis();
    });
}

/* Flex items that are squashed (content taller than the box, where it should
   have scrolled) or collapsed to zero height. Layout sizes, not bounding
   boxes, so entry animations and transforms don't count. */
async function layoutProblems(page) {
    return page.evaluate(() => {
        if (window.__oldFlexBasis) window.__oldFlexBasis();   // rows built since
        const name = e => e.id ? '#' + e.id : e.tagName.toLowerCase() +
            (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).join('.') : '');
        const out = new Set();
        for (const e of document.querySelectorAll('body *')) {
            if (!(e instanceof HTMLElement) || !e.getClientRects().length) continue;   // not rendered
            if (!/flex/.test(getComputedStyle(e.parentElement).display)) continue;
            const overflow = getComputedStyle(e).overflowY;
            if (overflow === 'visible' && e.scrollHeight > e.clientHeight + 2) out.add('squashed ' + name(e));
            else if (overflow !== 'visible' && e.clientHeight === 0 && e.scrollHeight > 2) out.add('collapsed ' + name(e));
        }
        return Array.from(out).sort();
    });
}

async function panelStats(page) { return (await page.request.get(PANEL + '/__stats')).json(); }
async function resetPanel(page) { await page.request.get(PANEL + '/__reset'); }

/* The player's <video> is moving forward: not paused, and its clock advances. */
async function expectPlaying(page, selector) {
    const sel = selector || '#player';
    await expect.poll(() => page.$eval(sel, v => !v.paused && v.readyState >= 2), { timeout: 30000 }).toBe(true);
    const t0 = await page.$eval(sel, v => v.currentTime);
    await expect.poll(() => page.$eval(sel, v => v.currentTime), { timeout: 15000 }).toBeGreaterThan(t0 + 1);
}

module.exports = { test, expect, KEY, PANEL, USER, PASS, FROZEN_ID, xtreamProfile, m3uProfile,
                   seed, withProfile, press, panelStats, resetPanel, expectPlaying,
                   emulateOldFlexbox, layoutProblems };
