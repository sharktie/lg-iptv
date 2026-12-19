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
                   seed, withProfile, press, panelStats, resetPanel, expectPlaying };
