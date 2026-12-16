#!/usr/bin/env node
/**
 * @file Render the bytefield sources in docs/bytefield/ to committed SVGs.
 *
 * A packed struct, a wire frame or a slot layout is a run of fields at known offsets,
 * not a graph of boxes and arrows. bytefield draws exactly that, so a memory layout
 * stops being ASCII art that nothing can check.
 *
 *   node docs/tools/bytefield-generate-svg.mjs          render into docs/markdown/assets/diagrams/
 *   node docs/tools/bytefield-generate-svg.mjs --check  render to memory and fail on any difference
 *
 * @note Sources are Clojure forms, which is bytefield-svg's input language, not a
 *       markup of ours. `(def row-height ...)` and `(draw-box ...)` are its API.
 *
 * The client, the concurrency limit and the drift check live in kroki.mjs.
 */

import { kroki_generate } from './kroki.mjs';

process.exit(await kroki_generate({
    tool: 'bytefield-generate-svg',   // message prefix, matching this file's name
    dir: 'bytefield',                 // docs/bytefield/
    ext: '.bytefield',
    endpoint: 'bytefield',            // kroki.io/bytefield/svg
    script: 'docs:bytefield',
}));
