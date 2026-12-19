/* CSS compatibility check — run by `npm run lint`, and by CI before every
 * release. It reads the BUILT stylesheets (dist/css), i.e. what the TV gets,
 * against the "browserslist" targets in package.json.
 *
 * Any CSS feature the oldest TVs lack fails the check — unless it is listed
 * below, where each entry says why it's acceptable. Adding a new feature means
 * deciding which: give it a fallback (as tools/build-css.js does for the first
 * two), or confirm the page still works without it and list it here.
 */
export default {
    plugins: ['stylelint-no-unsupported-browser-features'],
    rules: {
        'plugin/no-unsupported-browser-features': [true, {
            severity: 'error',
            ignorePartialSupport: true,
            ignore: [
                // Given fallbacks by tools/build-css.js (which also fails the
                // build if a var() is left without one).
                'css-variables',
                'flexbox-gap',
                // Cosmetic only: old TVs draw the same layout without them.
                'css-backdrop-filter',       // panels have a solid background underneath
                'css-scrollbar',             // custom scrollbar colours
                'css-focus-visible',         // the D-pad ring is the .tv-focus-visible class
                'css-focus-within',          // search box border highlight
                'css-sticky',                // VOD grid header scrolls instead of sticking
                'css-containment',           // layout hint; never on an ancestor of the video
                'css-gradients',             // Safari-only colour-interpolation detail
                'css-crisp-edges',           // QR code scaling in the problem report
                'font-family-system-ui',     // other fonts are listed after it
                'font-variant-numeric',      // tabular digits in the player menu
                'mdn-text-decoration-shorthand',
                'object-fit',                // video stretches rather than letterboxes on webOS 1/2
                'will-change'                // performance hint
            ]
        }]
    }
};
