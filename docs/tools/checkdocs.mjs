#!/usr/bin/env node
/**
 * Check the built documentation site: internal links and every image.
 *
 * This exists because docmd's builder and its validator disagree about how a
 * markdown link to an asset resolves, and only one of them can be right about
 * the site that actually ships:
 *
 *   ../assets/waves/x.svg   validate is happy; the builder emits ../../assets/,
 *                           which escapes the site root and 404s once the site
 *                           is served from a subdirectory, as GitLab Pages does.
 *   /assets/waves/x.svg     the builder resolves it correctly per page depth;
 *                           validate resolves it against docs/ and calls it
 *                           broken.
 *
 * The second form is used, because a working site beats a happy validator. This
 * script keeps `docmd validate` for prose links, ignores that one known class of
 * false positive, and then does the check validate cannot do at all: walk the
 * built HTML and confirm every image really resolves, under the base path the
 * site is deployed at rather than at the root.
 *
 *     node docs/tools/checkdocs.mjs
 *     node docs/tools/checkdocs.mjs --base /some/path/
 */

//& Imports
import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);

//& Paths
//? This script lives two levels below the repository root (docs/tools/), so
//? this climbs two levels. The docmd project itself (config, node_modules,
//? and the built site) lives under docs/, one level below ROOT.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..'); // Repository root
const DOCS = join(ROOT, 'docs');                                 // The docmd project root
const SITE = join(DOCS, 'public');                                // Built site

//& Known false positive
//! Only asset links are excused, and only because the builder gets them right.
//? Excusing anything broader would hide the prose link rot that validate is
//? genuinely good at catching.
const EXCUSED = /-> Broken link: target resolved to markdown\/assets\//;

/**
 * Run docmd validate, tolerating only the known asset false positive.
 *
 * @returns {Promise<string[]>} Broken links that are not excused.
 */
async function checkdocs_validate() {
    //- validate exits non-zero on any finding, so the output is what matters
    let output = '';
    try {
        const { stdout, stderr } = await run('npx', ['docmd', 'validate'], { cwd: DOCS });
        output = stdout + stderr;
    } catch (err) {
        output = (err.stdout || '') + (err.stderr || '');
    }

    //- Keep every complaint except the one class the builder handles correctly
    return output
        .split('\n')
        .filter((line) => line.includes('Broken link'))
        .filter((line) => !EXCUSED.test(line))
        .map((line) => line.trim());
}

/**
 * Collect every HTML file in the built site.
 *
 * @param {string} dir  Directory to walk.
 * @returns {Promise<string[]>} Absolute paths.
 */
async function checkdocs_pages(dir) {
    //- Depth-first, since docmd nests a directory per page
    const found = [];
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            found.push(...(await checkdocs_pages(full)));
        } else if (entry.name.endsWith('.html')) {
            found.push(full);
        }
    }

    return found;
}

/**
 * Confirm every image in the built site resolves inside it.
 *
 * @param {string} base  The path the site is served from.
 * @returns {Promise<string[]>} Images that would 404.
 */
async function checkdocs_images(base) {
    //- Resolve each src the way a browser would, against the deployed URL
    const problems = [];
    for (const page of await checkdocs_pages(SITE)) {
        const html = await readFile(page, 'utf8');
        const where = base + relative(SITE, dirname(page)).split('\\').join('/') + '/';
        for (const match of html.matchAll(/<img[^>]*\ssrc="([^"]+)"/g)) {
            const src = match[1];
            if (/^(https?:)?\/\//.test(src) || src.startsWith('data:')) {
                continue; // Not ours to resolve
            }

            const url = new URL(src, `http://x${where}`);          // Browser resolution, clamping included
            if (!url.pathname.startsWith(base)) {
                problems.push(`${relative(SITE, page)}: ${src} escapes the site root (-> ${url.pathname})`);
                continue;
            }

            const onDisk = join(SITE, url.pathname.slice(base.length));
            if (!existsSync(onDisk)) {
                problems.push(`${relative(SITE, page)}: ${src} -> ${url.pathname} does not exist`);
            }
        }
    }

    return problems;
}

/**
 * Check the built site and report.
 *
 * @returns {Promise<number>} 0 when the site is sound, 1 otherwise.
 */
async function main() {
    //- The site has to be built first; checking the source would miss the point
    if (!existsSync(SITE)) {
        console.error('checkdocs: no public/ - run pnpm docs:build first');
        return 1;
    }

    //? Defaults to the path this deployment is actually served from, derived
    //? from CI_PAGES_URL so no project has to hardcode its own GitLab Pages
    //? subdirectory here - a site that only works at the root is exactly the
    //? bug this catches. A local build with no CI_PAGES_URL falls back to the
    //? root, which is where `docmd dev`/a plain static-file server serves it.
    //! The trailing slash is load-bearing: checkdocs_images() concatenates
    //! `base` straight into a path and compares with startsWith(base), so a
    //! CI_PAGES_URL without one (the normal case) would corrupt every check.
    const flag = process.argv.indexOf('--base');
    const explicit = flag > -1 ? process.argv[flag + 1] : null;
    const derived = process.env.CI_PAGES_URL ? new URL(process.env.CI_PAGES_URL).pathname : '/';
    const base = (explicit ?? derived).replace(/\/?$/, '/');

    const links = await checkdocs_validate();     // Prose links, minus the excused class
    const images = await checkdocs_images(base);  // Every image, as a browser would fetch it

    //- Report everything at once so one run fixes the whole site
    const problems = [...links, ...images];
    if (problems.length > 0) {
        for (const line of problems) {
            console.error(`checkdocs: ${line}`);
        }
        console.error(`checkdocs: ${problems.length} problem(s)`);
        return 1;
    }

    const pages = (await checkdocs_pages(SITE)).length;
    console.log(`checkdocs: ${pages} pages, links and images all resolve under ${base}`);

    return 0;
}

process.exit(await main()); // Propagate the status to the shell
