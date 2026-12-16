/**
 * @file Render diagram sources to committed SVGs through Kroki.
 *
 * Shared by the one-tool-per-format entry points beside this file. Each of those is a
 * name, a source directory, a file extension and a Kroki endpoint; everything else -
 * the HTTP call, the concurrency limit, the drift comparison, the exit status - is the
 * same work and lives here once. A fix to the client should not have to land three
 * times.
 *
 * The SVGs are COMMITTED, for the same reason a generated table is committed: the
 * artefact the site actually serves should be visible in a diff, and a docs build
 * should not need the network. Only these tools do, and only when a source changes.
 *
 * KROKI_URL overrides the endpoint, for a self-hosted instance:
 *
 *   KROKI_URL=http://kroki.internal:8000 node docs/tools/<format>-generate-svg.mjs
 */

//& Imports
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

//& Paths
//? A diagram source is something an author writes, not a build-time script, so it
//? lives at docs/<format>/ rather than under tools/; tools/ holds only things that
//? execute. The SVGs land under markdown/assets/, where docmd copies them into the
//? site - every format writes to the same directory, because the page referencing one
//? does not care which renderer drew it.
const HERE = dirname(fileURLToPath(import.meta.url));                  // docs/tools/
const ROOT = join(HERE, '..', '..');                                   // Repository root
const OUT_DIR = join(ROOT, 'docs', 'markdown', 'assets', 'diagrams');  // Generated SVGs

const KROKI = process.env.KROKI_URL || 'https://kroki.io';

//! Four at a time, not all of them at once.
//? The public instance is a free service being asked to run a renderer per request. A
//? burst of twenty-odd is rude and gets rate-limited, which reads at this end as an
//? intermittent failure rather than as the throttling it actually is.
const CONCURRENCY = 4;

/**
 * Post one source to Kroki and return the SVG.
 *
 * @param {string} endpoint Kroki's path segment for the format, e.g. `d2`.
 * @param {string} source   The diagram text.
 * @param {string} name     The file's basename, for the error message.
 * @returns {Promise<string>} The rendered SVG.
 */
async function kroki_render(endpoint, source, name) {
    //- Kroki answers 4xx with the renderer's own diagnostic in the body
    const response = await fetch(`${KROKI}/${endpoint}/svg`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: source,
    });

    if (!response.ok) {
        const detail = (await response.text()).trim().split('\n')[0];
        throw new Error(`${name}: kroki returned ${response.status} - ${detail}`);
    }

    return response.text();
}

/**
 * Run a list of tasks a few at a time.
 *
 * @param {Array<() => Promise<any>>} tasks The work.
 * @param {number} limit                    How many may run at once.
 * @returns {Promise<void>} Resolves once every task has run.
 */
async function kroki_pool(tasks, limit) {
    //- A shared cursor, so a slow render does not hold up the ones behind it
    let next = 0;

    const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
        for (;;) {
            const index = next++;
            if (index >= tasks.length) {
                return;
            }
            await tasks[index]();
        }
    });

    await Promise.all(workers);
}

/**
 * Render every source in one format's directory, and either write or compare.
 *
 * @param {object} spec           What distinguishes this format.
 * @param {string} spec.tool      The tool's own name, used as the message prefix.
 * @param {string} spec.dir       Source directory name under `docs/`.
 * @param {string} spec.ext       Source file extension, including the dot.
 * @param {string} spec.endpoint  Kroki path segment for the format.
 * @param {string} spec.script    The npm script that regenerates, named in hints.
 * @returns {Promise<number>} 0 when everything is current, 1 otherwise.
 */
export async function kroki_generate(spec) {
    const { tool, dir, ext, endpoint, script } = spec;
    const check = process.argv.includes('--check');
    const srcDir = join(ROOT, 'docs', dir);

    if (!existsSync(srcDir)) {                      // A wrong path must say so, not throw ENOENT
        console.error(`${tool}: missing ${srcDir}`);
        return 1;
    }

    const names = (await readdir(srcDir)).filter((n) => n.endsWith(ext)).sort();
    if (names.length === 0) {
        console.error(`${tool}: no ${ext} under ${srcDir} - a renderer with nothing to render is a broken path`);
        return 1;
    }

    if (!check) {
        await mkdir(OUT_DIR, { recursive: true });
    }

    const problems = [];
    let written = 0;
    let current = 0;

    await kroki_pool(
        names.map((name) => async () => {
            const source = await readFile(join(srcDir, name), 'utf8');
            const target = join(OUT_DIR, `${basename(name, ext)}.svg`);

            let svg;
            try {
                svg = await kroki_render(endpoint, source, name);
            } catch (err) {
                problems.push(err.message);
                return;
            }

            //? A render that succeeds IS the syntax check: Kroki refuses a malformed
            //? diagram with the renderer's own message, which is the only thing a
            //? separate syntax-check pass would have told us.
            if (!check) {
                await writeFile(target, svg, 'utf8');
                ++written;
                return;
            }

            if (!existsSync(target)) {
                problems.push(`${name}: no committed SVG - run 'pnpm run ${script}'`);
                return;
            }
            if ((await readFile(target, 'utf8')) !== svg) {
                problems.push(`${name}: committed SVG differs from the source - run 'pnpm run ${script}'`);
                return;
            }
            ++current;
        }),
        CONCURRENCY,
    );

    if (problems.length > 0) {
        for (const line of problems.sort()) {
            console.error(`${tool}: ${line}`);
        }
        console.error(`${tool}: ${problems.length} problem(s)`);
        return 1;
    }

    console.log(check
        ? `${tool}: ${current} diagram(s) match their source`
        : `${tool}: rendered ${written} diagram(s) into docs/markdown/assets/diagrams/`);

    return 0;
}
