/**
 * @file Render mermaid with the ELK layout engine, and follow the theme.
 *
 * docmd's mermaid plugin loads mermaid from a CDN and renders with dagre, its default
 * layout. dagre is fine for a handful of nodes and hopeless past that: a thirty-class
 * diagram came out 1878x3961 - a four-thousand-pixel portrait column in a page whose
 * content is 1128 wide. The same diagram through ELK is 2999x2192.
 *
 * ELK is not in mermaid core. Since v11 it ships as @mermaid-js/layout-elk and has to
 * be handed to mermaid with registerLayoutLoaders(), which docmd never does - so
 * `layout: elk` in a diagram's frontmatter is silently ignored on a stock docmd site.
 *
 * This file also fixes a second defect: docmd picks a palette once, at first render,
 * and never revisits it. Toggle the theme and every diagram keeps the old one until a
 * reload. Rendering here means the theme toggle can re-render.
 *
 * @note Loaded through docmd's `customJs`, which emits a CLASSIC script tag. That is
 *       load-bearing: a classic script runs before the deferred module docmd renders
 *       from, which is the only moment the source text is still in the DOM to claim.
 */

//& Configuration
//? Same CDN and major version docmd itself uses, so mermaid is one module instance and
//? one download, not two. The ELK package is a 356-byte shim over its own chunk.
//? Measured on a thirty-class diagram, as height once scaled into a 1128px column:
//? SIMPLE 622px, BRANDES_KOEPF and the layered default 824, LINEAR_SEGMENTS 870,
//? NETWORK_SIMPLEX 950, and dagre - what docmd gives you - 2379. SIMPLE spreads a dense
//? graph sideways instead of stacking it, which is the shape a page can actually show.
//?
//? Only layered ELK is usable here: elk.stress, elk.force and elk.mrtree all throw
//? `Cannot read properties of undefined` on a class diagram, and `mergeEdges: true`
//? fails with a geometry error. A diagram that sets its own `layout:` is left alone.
const PLACEMENT = 'SIMPLE';

const MERMAID_URL = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
const ELK_URL = 'https://cdn.jsdelivr.net/npm/@mermaid-js/layout-elk@0/dist/mermaid-layout-elk.esm.min.mjs';

/**
 * Take the mermaid blocks away from docmd's initialiser, keeping their source.
 *
 * @returns {Array<{host: HTMLElement, source: string}>} One entry per claimed block.
 */
function elk_claim() {
    //! This must run synchronously, before the first await, or docmd renders first.
    //? docmd's initialiser selects `.mermaid:not([data-processed])`, reads the element's
    //? textContent as the diagram source and replaces its innerHTML. Marking the flag
    //? here makes it skip the block; taking a copy of the text first is what lets this
    //? file render it later, because the flag alone would leave the source on the page.
    const claimed = [];
    for (const host of document.querySelectorAll('.mermaid:not([data-processed])')) {
        claimed.push({ host, source: host.textContent });
        host.setAttribute('data-processed', 'true');
        host.textContent = '';
    }
    return claimed;
}

/**
 * The mermaid theme name matching the page's current theme.
 *
 * @returns {string} A mermaid built-in theme name.
 */
function elk_theme() {
    const explicit = document.documentElement.getAttribute('data-theme');
    const dark = explicit ? explicit === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    return dark ? 'dark' : 'default';
}

/**
 * Render every claimed block, replacing whatever is there.
 *
 * @param {object} mermaid  The mermaid module's default export.
 * @param {Array<{host: HTMLElement, source: string}>} claimed  The blocks.
 * @returns {Promise<void>} Resolves once all have been drawn.
 */
async function elk_draw(mermaid, claimed) {
    //? Fills off, one grey outline, theme-provided text. mermaid's dark theme fills
    //? clusters #474949 and nodes #1f2020 against a #0d0d0f page, so a diagram arrives as
    //? a stack of grey slabs while the committed SVGs beside it are outline-on-nothing.
    //? #767676 is the same border the PlantUML sources use - it clears 4.3:1 on both the
    //? light and the dark page - and leaving textColor to the theme is what keeps labels
    //? readable in each, which a single fixed grey could not do.
    mermaid.initialize({
        startOnLoad: false,
        theme: elk_theme(),
        securityLevel: 'strict',
        themeVariables: {
            clusterBkg: 'transparent',
            clusterBorder: '#767676',
            mainBkg: 'transparent',
            nodeBorder: '#767676',
            lineColor: '#767676',
            //! Edge labels have their own background, and the keyword `transparent` fails.
            //? Left at the default, turning the node fills off exposed every arrow label as
            //? a grey chip. But mermaid does not pass the value through: it parses it into a
            //? colour and its own `.edgeLabel rect{opacity:0.5}` rule then applies half
            //? alpha, so `transparent` came out as rgba(0,0,0,0.5) - black chips on the
            //? light theme, worse than the default. An explicit zero-alpha colour survives
            //? both steps.
            edgeLabelBackground: 'rgba(0, 0, 0, 0)',
        },
    });

    await Promise.all(claimed.map(async ({ host, source }, index) => {
        //? A diagram may already ask for a layout in its own frontmatter. Prepending
        //? another config block would give mermaid two, so only diagrams that say
        //? nothing get ELK imposed on them.
        const asks = /^\s*---[\s\S]*?\blayout\s*:/.test(source);
        const text = asks ? source : `---\nconfig:\n  layout: elk\n  elk:\n    nodePlacementStrategy: ${PLACEMENT}\n---\n${source}`;

        try {
            const { svg } = await mermaid.render(`mermaid-elk-${index}-${elk_theme()}`, text);
            host.innerHTML = svg;
            host.classList.add('docmd-mermaid-rendered');   // what diagram-viewer.js looks for
        } catch (err) {
            //! A diagram that fails to parse must say so, not vanish.
            host.textContent = `mermaid: ${err.message}`;
            host.setAttribute('data-mermaid-error', 'true');
        }
    }));

    //? Claiming these blocks means docmd's initialiser never sees them, so it never
    //? builds its own zoom/pan/fullscreen controls over them either. diagram-viewer.js
    //? provides one set for every diagram on the page; this is how it is told to look.
    document.dispatchEvent(new CustomEvent('docmd:diagrams-drawn'));
}

//& Entry
const claimed = elk_claim();                    // synchronous, before docmd's module runs

if (claimed.length > 0) {
    (async () => {
        const mermaid = (await import(MERMAID_URL)).default;
        const elk = (await import(ELK_URL)).default;
        mermaid.registerLayoutLoaders(elk);      // what makes `layout: elk` mean anything
        await elk_draw(mermaid, claimed);

        //- Re-render on a theme change, which docmd's own initialiser never does
        //? mermaid bakes its palette into the SVG at render time, so a diagram drawn on
        //? the dark theme stays dark on the light one until the page is reloaded.
        new MutationObserver(() => elk_draw(mermaid, claimed)).observe(
            document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    })();
}
