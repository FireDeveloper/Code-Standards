#!/usr/bin/env node
/**
 * @file Render the PlantUML sources in docs/plantuml/ to committed SVGs.
 *
 * PlantUML is Java, and a docs repo has no Java anywhere else. Rather than install a
 * runtime to render a handful of diagrams, the sources go to Kroki over HTTP.
 *
 *   node docs/tools/plantuml-generate-svg.mjs          render into docs/markdown/assets/diagrams/
 *   node docs/tools/plantuml-generate-svg.mjs --check  render to memory and fail on any difference
 *
 * The client, the concurrency limit and the drift check live in kroki.mjs.
 */

import { kroki_generate } from './kroki.mjs';

process.exit(await kroki_generate({
    tool: 'plantuml-generate-svg',   // message prefix, matching this file's name
    dir: 'plantuml',                 // docs/plantuml/
    ext: '.puml',
    endpoint: 'plantuml',            // kroki.io/plantuml/svg
    script: 'docs:plantuml',
}));
