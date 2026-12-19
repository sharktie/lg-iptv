/* Every page loads without a script error, with and without a profile, and the
   generated stylesheets keep working on an engine without CSS variables. */
'use strict';

const { test, expect, withProfile, seed, xtreamProfile, press, KEY } = require('./helpers');

const PAGES = ['/index.html', '/pages/livetv.html', '/pages/vod.html', '/pages/catchup.html',
               '/pages/settings.html', '/pages/player.html'];

test.describe('every page', () => {
    for (const p of PAGES) {
        test(`${p} loads cleanly with no profile`, async ({ page }) => {
            await seed(page, {});
            await page.goto(p);
            await page.waitForTimeout(1500);
            await expect(page.locator('body')).toBeVisible();
        });

        test(`${p} loads cleanly with a profile`, async ({ page }) => {
            await withProfile(page, xtreamProfile());
            await page.goto(p);
            await page.waitForTimeout(1500);
            await expect(page.locator('body')).toBeVisible();
        });
    }

    /* webOS 3 (Chromium 38) has no CSS custom properties and drops every
       declaration that uses var(). Simulate that by stripping those
       declarations from the built stylesheets: the page must still be the
       app's colours, not black text on a black page. */
    test('the built CSS works without custom properties', async ({ page }) => {
        await seed(page, {});
        for (const p of ['/index.html', '/pages/settings.html']) {
            await page.goto(p);
            const colours = await page.evaluate(async () => {
                for (const link of Array.from(document.querySelectorAll('link[rel=stylesheet]'))) {
                    const css = await (await fetch(link.href)).text();
                    const style = document.createElement('style');
                    // Drop each declaration that uses var(), as the old engine does —
                    // per declaration, not per line: several can share a line.
                    style.textContent = css.replace(/[\w-]+\s*:[^;{}]*var\(--[^;{}]*;?/g, '');
                    document.head.appendChild(style);
                    link.remove();
                }
                const s = getComputedStyle(document.body);
                return { bg: s.backgroundColor, fg: s.color };
            });
            expect(colours, p).toEqual({ bg: 'rgb(12, 12, 14)', fg: 'rgb(240, 240, 245)' });
        }
    });

    test('the home screen D-pad moves between tiles', async ({ page }) => {
        await seed(page, {});
        await page.goto('/index.html');
        await expect(page.locator('#tile-livetv')).toHaveClass(/tv-focus-visible/);
        await press(page, KEY.RIGHT);
        await expect(page.locator('#tile-vod')).toHaveClass(/tv-focus-visible/);
        await press(page, KEY.RIGHT);
        await press(page, KEY.DOWN);
        await expect(page.locator('#tile-settings')).toHaveClass(/tv-focus-visible/);
    });

    test('flex-gap fallback margins apply when the class is set', async ({ page }) => {
        await seed(page, {});
        await page.goto('/index.html');
        const margin = await page.evaluate(() => {
            document.documentElement.classList.add('no-flex-gap');
            return getComputedStyle(document.getElementById('tile-vod')).marginLeft;
        });
        expect(parseFloat(margin)).toBeGreaterThan(0);
    });
});
