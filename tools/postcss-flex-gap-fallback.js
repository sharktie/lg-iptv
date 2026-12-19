/* tools/postcss-flex-gap-fallback.js — margins in place of flex `gap` on
 * engines that ignore it.
 *
 * Chromium only honours `gap` on flex containers from version 84, so on webOS
 * 3, 4, 5 and 6 every gap was silently zero and controls sat flush against
 * each other. assets/boot.js measures support and stamps `html.no-flex-gap`
 * where it's missing; for every rule with a gap this plugin adds the
 * equivalent margins on its children under that class.
 *
 * The published flex-gap polyfills implement it with CSS custom properties,
 * which those same engines don't have either — hence this one.
 *
 * Children with an `auto` margin (how a row pushes its last item to the far
 * edge) get the auto re-asserted afterwards at a specificity the margin rules
 * can't beat, so the fallback can't undo them.
 */
'use strict';

const CLASS = 'no-flex-gap';
/* Two :not(#…) clauses add two ids' worth of specificity without matching
   anything real. */
const BOOST = 'html.' + CLASS + ':not(#_nfg1):not(#_nfg2)';

function isZero(v) { return /^0(\.0+)?([a-z%]+)?$/i.test(String(v).trim()); }

/* The value an old engine actually uses: the last declaration of `prop` that
   doesn't depend on var(). (postcss-custom-properties has already put a
   resolved copy in front of any var() declaration.) */
function plainValue(rule, prop) {
    let value = null;
    rule.each(function (node) {
        if (node.type === 'decl' && node.prop.toLowerCase() === prop && node.value.indexOf('var(') === -1) {
            value = node.value;
        }
    });
    return value;
}

/* html.no-flex-gap + selector, merged into a leading `html` / `:root` rather
   than producing `html.no-flex-gap html …`, which never matches. */
function scope(prefix, sel) {
    sel = sel.trim();
    if (/^:root\b/.test(sel)) return prefix + sel.slice(5);
    if (/^html(?![\w-])/.test(sel)) return prefix + sel.slice(4);
    return prefix + ' ' + sel;
}

function insideKeyframes(node) {
    for (let p = node.parent; p; p = p.parent) {
        if (p.type === 'atrule' && /keyframes$/i.test(p.name)) return true;
    }
    return false;
}

function gapRule(rule, postcss) {
    const gap    = plainValue(rule, 'gap');
    const rowGap = plainValue(rule, 'row-gap') || (gap ? gap.split(/\s+/)[0] : null);
    const colGap = plainValue(rule, 'column-gap') || (gap ? (gap.split(/\s+/)[1] || gap.split(/\s+/)[0]) : null);
    if (!rowGap && !colGap) return null;

    let dir = plainValue(rule, 'flex-direction') || 'row';
    const flow = plainValue(rule, 'flex-flow') || '';
    if (/column/.test(flow)) dir = /column-reverse/.test(flow) ? 'column-reverse' : 'column';
    else if (/row-reverse/.test(flow)) dir = 'row-reverse';
    const wrapValue = plainValue(rule, 'flex-wrap') || flow;
    const wrap = /\bwrap/.test(wrapValue) && !/nowrap/.test(wrapValue);

    const column = dir.indexOf('column') === 0, reverse = /reverse/.test(dir);
    const main   = column ? rowGap : colGap;
    const cross  = column ? colGap : rowGap;
    const sels   = rule.selectors.map(function (s) { return scope('html.' + CLASS, s); });

    if (wrap) {
        /* No "first item of each line" selector exists, so a wrapping row
           trades the leading edge for the trailing one: every item gets the
           margin on its far side. */
        const out = postcss.rule({ selectors: sels.map(function (s) { return s + ' > *'; }) });
        if (main && !isZero(main))   out.append({ prop: column ? 'margin-bottom' : 'margin-right', value: main });
        if (cross && !isZero(cross)) out.append({ prop: column ? 'margin-right' : 'margin-bottom', value: cross });
        return out.nodes.length ? out : null;
    }
    if (!main || isZero(main)) return null;
    const side = column ? (reverse ? 'margin-bottom' : 'margin-top')
                        : (reverse ? 'margin-right'  : 'margin-left');
    return postcss.rule({ selectors: sels.map(function (s) { return s + ' > * + *'; }) })
                  .append({ prop: side, value: main });
}

function autoSides(rule) {
    const sides = {};
    rule.each(function (d) {
        if (d.type !== 'decl') return;
        const prop = d.prop.toLowerCase();
        const m = /^margin-(top|right|bottom|left)$/.exec(prop);
        if (m) { if (/^auto$/i.test(d.value.trim())) sides[m[1]] = true; return; }
        if (prop !== 'margin') return;
        const v = d.value.trim().split(/\s+/);
        const four = v.length === 1 ? [v[0], v[0], v[0], v[0]]
                   : v.length === 2 ? [v[0], v[1], v[0], v[1]]
                   : v.length === 3 ? [v[0], v[1], v[2], v[1]] : v;
        ['top', 'right', 'bottom', 'left'].forEach(function (s, i) {
            if (/^auto$/i.test(four[i])) sides[s] = true;
        });
    });
    return Object.keys(sides);
}

module.exports = function flexGapFallback() {
    return {
        postcssPlugin: 'flex-gap-fallback',
        OnceExit(root, helpers) {
            const postcss = helpers.postcss;
            const autos = [];   // [container, rule] — re-asserted at the end of that container
            root.walkRules(function (rule) {
                if (insideKeyframes(rule) || rule.selector.indexOf('.' + CLASS) !== -1) return;
                const fallback = gapRule(rule, postcss);
                if (fallback) rule.after(fallback);
                const sides = autoSides(rule);
                if (sides.length) {
                    const r = postcss.rule({ selectors: rule.selectors.map(function (s) { return scope(BOOST, s); }) });
                    sides.forEach(function (s) { r.append({ prop: 'margin-' + s, value: 'auto' }); });
                    autos.push([rule.parent, r]);
                }
            });
            /* Auto margins inside an @media are re-asserted inside the same
               @media, so they apply exactly where the original did. */
            autos.forEach(function (pair) { pair[0].append(pair[1]); });
        }
    };
};
module.exports.postcss = true;
