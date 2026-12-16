#!/usr/bin/env node
/**
 * Render the WaveDrom sources in docs/wavedrom/ into committed SVGs under
 * docs/markdown/assets/waves/.
 *
 * The diagrams are generated at build time rather than in the reader's browser,
 * which is a deliberate trade. docmd's own mermaid plugin fetches roughly 500 KB
 * from a CDN when a page needs it; a specification someone reads at a bench with
 * a scope in the other hand should not need the internet. A committed SVG also
 * costs the reader no JavaScript at all.
 *
 * Run with --check in CI: it renders into memory and fails if anything on disk
 * disagrees, the same contract as any other generated-file drift check
 * (a code generator, a formatter, a lockfile).
 *
 *     node docs/tools/wavedrom-render.mjs            regenerate
 *     node docs/tools/wavedrom-render.mjs --check    fail on drift
 *
 * A source is an ES module exporting a WaveDrom description, rather than JSON,
 * so it can carry comments explaining what the diagram is claiming without
 * needing a JSON5 parser.
 */

//& Imports
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import wavedrom from 'wavedrom';

//& Paths
//? A diagram source is something an author writes, not a build-time script, so it
//? lives at docs/wavedrom/ rather than under tools/; tools/ holds only things that
//? execute. OUT_DIR reaches docs/markdown/assets/waves/ from the repository root:
//? the markdown pages and their assets live one level deeper than docs/tools/.
const HERE = dirname(fileURLToPath(import.meta.url));  // docs/tools/
const ROOT = join(HERE, '..', '..');                   // Repository root
const SRC_DIR = join(ROOT, 'docs', 'wavedrom');        // Hand-written sources
const OUT_DIR = join(ROOT, 'docs', 'markdown', 'assets', 'waves'); // Generated SVGs

//& Presentation
//! The SVG carries its own background; the docs site has a dark theme.
//? WaveDrom draws dark strokes on nothing, which vanishes on a dark page. A
//? white panel baked into each file is legible on the light theme, the dark
//? theme, both of GitLab's themes and on paper, with no CSS and no theme
//? detection to keep in step.
const PAD = 12;              // Breathing room around the diagram, in pixels
const BACKGROUND = '#ffffff'; // The panel colour
const RADIUS = 6;             // Rounded corners, matching the docs cards

/**
 * Wrap a rendered diagram in a padded background panel.
 *
 * @param {Array} tree  The onml tree WaveDrom produced.
 * @returns {Array} The same tree, padded and backed.
 */
function wavedrom_panel(tree) {
    //- Take the size WaveDrom decided on, then grow it by the padding
    const attrs = tree[1];                       // The svg element's attributes
    const width = Number(attrs.width) + PAD * 2; // Room on both sides
    const height = Number(attrs.height) + PAD * 2;

    //- Restate every size, or the viewBox and the element disagree
    const padded = {
        ...attrs,
        width,
        height,
        viewBox: `0 0 ${width} ${height}`,
    };

    //- The panel goes behind everything, and the content shifts in by the padding
    const children = tree.slice(2);                                        // style, defs, g
    const background = ['rect', { x: 0, y: 0, width, height, rx: RADIUS, fill: BACKGROUND }];
    const shifted = ['g', { transform: `translate(${PAD}, ${PAD})` }, ...children];

    return ['svg', padded, background, shifted];
}

/**
 * Render one source module to SVG text.
 *
 * @param {string} file  Absolute path to the source module.
 * @param {number} index  Position in the run; WaveDrom uses it for element ids.
 * @returns {Promise<string>} The SVG document.
 */
async function wavedrom_render(file, index) {
    //- A source is a module, so importing it is how it is read
    const module = await import(pathToFileURL(file).href); // Fresh each run
    const source = module.default;                         // The WaveDrom description
    if (!source) {
        throw new Error(`${basename(file)} has no default export`);
    }

    //- Hand it to WaveDrom, then wrap the result
    const tree = wavedrom.renderAny(index, source, wavedrom.waveSkin); // onml tree
    const svg = wavedrom.onml.stringify(wavedrom_panel(tree));         // Padded and backed

    return svg + '\n'; // Trailing newline, so the file is well formed for git
}

/**
 * Render every source, writing or checking as asked.
 *
 * @returns {Promise<number>} 0 when everything agreed or was written, 1 on drift.
 */
async function main() {
    const check = process.argv.includes('--check'); // Compare rather than write

    //- The sources are the input, so there must be some
    if (!existsSync(SRC_DIR)) {
        console.error(`wavedrom-render: missing ${SRC_DIR}`);
        return 1;
    }
    const names = (await readdir(SRC_DIR)).filter((n) => n.endsWith('.mjs')).sort();
    if (names.length === 0) {
        console.error(`wavedrom-render: no .mjs sources in ${SRC_DIR}`);
        return 1;
    }

    if (!check) {
        await mkdir(OUT_DIR, { recursive: true }); // Only needed when writing
    }

    //- One diagram at a time, so a bad source names itself
    const stale = [];                                    // Files that disagree
    for (const [index, name] of names.entries()) {
        const out = join(OUT_DIR, name.replace(/\.mjs$/, '.svg'));
        let svg;
        try {
            svg = await wavedrom_render(join(SRC_DIR, name), index);
        } catch (err) {
            console.error(`wavedrom-render: ${name}: ${err.message}`);
            return 1;
        }

        //- In check mode nothing is written; the comparison is the whole point
        if (check) {
            const current = existsSync(out) ? await readFile(out, 'utf8') : null;
            if (current !== svg) {
                stale.push(current === null ? `${name} has never been rendered` : `${name} is out of date`);
            }
            continue;
        }

        await writeFile(out, svg, 'utf8');
        console.log(`wavedrom-render: wrote  docs/markdown/assets/waves/${basename(out)}`);
    }

    //- Report everything at once so one run fixes the whole set
    if (stale.length > 0) {
        for (const line of stale) {
            console.error(`wavedrom-render: ${line}`);
        }
        console.error(`wavedrom-render: ${stale.length} diagram(s) out of date; run node docs/tools/wavedrom-render.mjs`);
        return 1;
    }

    console.log(`wavedrom-render: ${names.length} diagrams ${check ? 'up to date' : 'rendered'}`);

    return 0;
}

process.exit(await main()); // Propagate the status to the shell
