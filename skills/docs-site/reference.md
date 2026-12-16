# Documentation sites - reference

The rules are in `SKILL.md` beside this file; this page is the detail behind them. `comments.md`, `formatting.md` and `foldering.md` are references of the `code-standards` skill.

A specification, protocol, or library worth writing down is worth a real docs site, not a wall of loose markdown. This project standardizes on [docmd](https://docmd.io/) - a small static-site generator with a JS/JSON config, a search index, sitemaps, and an `llms.txt`/`llms-full.txt` plugin - plus a fixed folder layout and two small Node tools that close two real gaps docmd leaves open. All of it ships as a canonical, copy-verbatim bundle.

## The canonical bundle - copy it in, don't rebuild it

`docs/`, at this plugin's root (beside `bin/`, `.clang-format`), same doctrine as the formatting config: **one canonical copy, never hand-written per project.**

```
docs/
├── package.example.json          # docs:dev/build/validate/waves/plantuml/check scripts
├── docmd.config.example.js        # src/out, theme, layout - navigation is a placeholder
├── pnpm-workspace.yaml            # pnpm 11 install-script policy
├── .gitignore                     # node_modules/, public/, dist/, site/, .pnpm-store/
├── docs-ci.yml                    # docs:validate + pages jobs - see "CI wiring" below
├── markdown/
│   └── assets/
│       ├── docs.css               # column/table/print rules for dense reference docs
│       ├── diagram-viewer.js      # pan/zoom/fullscreen over every diagram - see below
│       └── mermaid-elk.js         # renders mermaid with the ELK layout - see below
├── bytefield/
│   └── example.bytefield          # disposable starter diagram, see "Byte and memory layouts"
├── plantuml/
│   └── example.puml               # disposable starter diagram, see "PlantUML diagrams"
├── wavedrom/
│   └── example.mjs                # disposable starter diagram, see "WaveDrom diagrams"
└── tools/
    ├── wavedrom-render.mjs        # renders ../wavedrom/*.mjs to committed SVGs
    ├── plantuml-generate-svg.mjs  # renders ../plantuml/*.puml to committed SVGs, via Kroki
    ├── bytefield-generate-svg.mjs # renders ../bytefield/*.bytefield, via Kroki
    ├── kroki.mjs                  # the shared Kroki client the *-generate-svg tools use
    └── checkdocs.mjs              # the docmd validator workaround - see below
```

Bootstrap into a new or existing repo:

```
cp -r <plugin root>/docs/. <repo root>/docs/
cd <repo root>/docs
mv package.example.json package.json          # then fill in name/description
mv docmd.config.example.js docmd.config.js     # then fill in title/navigation/footer/seo
pnpm install
pnpm docs:waves && pnpm docs:plantuml && pnpm docs:bytefield && pnpm docs:build && pnpm docs:validate && pnpm docs:check
```

The trailing `/.` on the `cp` source is load-bearing, not a typo: `docs/*` is a bash glob and silently skips dotfiles, so the copy would look complete while quietly missing `.gitignore`.

That last line is the load-verification step, the same idea as `clang-format --style=file --dump-config > /dev/null` in `formatting.md`: if it fails against the bundle's own placeholder content and the stock `docs/wavedrom/example.mjs`, something about the bundle itself is broken, not the consuming project.

**Never hand-write a `docs/` layout, the CSS theme, or the WaveDrom tooling from memory.** If something in the bundle genuinely needs to change, change the plugin's copy - a versioned, reviewed change for every project that uses it - never one project's local fork.

## Why a fixed layout, and why `markdown/` under `docs/`

`docs/` is the project's whole docs *site* - config, dependencies, build output, tooling - not just its pages. Pages live one level deeper, in `docs/markdown/`, for a mechanical reason: docmd copies `<src>/assets/` into the built site as a special case, so wherever `docmd.config.js`'s `src` points, an `assets/` sibling of the pages *is* the asset pipeline. Moving the CSS theme (or anything else meant to ship with the site) to a different location silently stops it from being copied at all.

`docs/tools/` sits **beside** `markdown/`, not inside it - it holds build-time scripts (the WaveDrom renderer, the validator), not page content, so it is never scanned as a page. If a page's own path happens to also be named `tools/` (e.g. a "Frame decoder" tool page at `/tools/decoder/`), that page's source file lives at `docs/markdown/tools/decoder.md` - a coincidence of naming, not a conflict; docmd only ever scans `markdown/`.

## Writing the markdown: one line per paragraph

docmd renders with markdown-it **`breaks: true`**. A newline inside a paragraph is a `<br>` on the page, so **the source's line breaks are the page's line breaks**.

Write each paragraph as one line, however long. Let the browser wrap it to the column - that is the only thing that reflows to the reader's viewport.

Hard-wrapping prose at 80 or 88 columns, the habit every other markdown project rewards, produces a page of short ragged lines that ignore the window width. It does not look like a wrapping bug, which is what makes it expensive: it looks like the theme is broken, and the reader's first impression is of a site that cannot set type. One 78-page site carried 2,777 of these before anyone traced it to the renderer. Re-breaking the prose "semantically" - one clause per line - is the same mistake wearing better clothes; it renders as verse.

| | Renders as |
|---|---|
| One line per paragraph | A paragraph that reflows to the column |
| Wrapped at 88 columns | A ragged block frozen at 88 columns |
| One clause per line | A poem |

The cost is that a reworded sentence rewrites its whole paragraph line in the diff. That is the honest price of the renderer's default, and it is worth paying: prose is reviewed by reading it, not by scanning a column of unchanged words.

`markdown: { breaks: false }` in `docmd.config.js` is the other consistent choice - CommonMark semantics, where a single newline is a space and wrapped source is free. Take it only deliberately, and know what it costs: a line break an author wanted then does nothing, and every existing `<br>` in the site disappears at once.

This rule does not touch code fences, which keep every newline because a fence is not prose, and it does not touch tables, which are one row per line by definition.

## Counts: never number what the repo contains

The same rule as `comments.md` - it is repeated here because a page is usually written without a comment in sight, and this is where it gets broken.

Do not write a number that counts what the repository contains. Not in prose, not in a heading, not in a table cell.

| Instead of | Write |
|---|---|
| `## The four gates` | `## The gates` |
| `## Configuration: sixteen leaves` | `## Configuration` |
| `## The fourteen sources` | `## The sources` |
| `Four steps, in this order:` | `The steps, in this order:` |
| `Eight presets. Each is three commands in the same shape:` | `Every preset is the same shape:` |
| `Sixteen files use it` | `It is used throughout` |
| `Two things about that picture are worth stating plainly` | `That picture is worth stating plainly` |
| `Forty-one files, 8,813 lines.` | (delete the sentence) |

A heading rename is safe as long as nothing links to its anchor - grep for `](/path/#anchor)` before renaming, and rename freely when there are none. The in-page nav regenerates itself.

**Keep a value:** `sixteen bytes`, `at most twenty characters`, `28,862 bytes of flash`. **Keep anaphora:** `the narrower of the two wins`. **Keep language facts** and **dated archives** - a design log that records a past moment cannot go stale, so leave it alone.

The test, and the worked exemptions, are in `comments.md`.

## The docmd builder/validator disagreement - why `checkdocs.mjs` exists

docmd's builder and its own `docmd validate` CLI disagree about how a root-absolute asset link resolves:

| Link form | `docmd build` | `docmd validate` |
|---|---|---|
| `/assets/x.svg` | resolves correctly at every page depth | calls it broken (resolves against `markdown/` instead) |
| `../assets/x.svg` | escapes the site root once nested, 404s under a subdirectory deploy | happy |

The first form is the one that actually works once a site is served from a subdirectory - which is the normal case for GitLab Pages. `checkdocs.mjs` runs `docmd validate` for everything it is genuinely good at (prose link rot), excuses only that one known false-positive class via a narrow regex, and then does the check `validate` cannot do at all: walks the *built* HTML and confirms every `<img>` actually resolves on disk, under the real deployed base path - derived from `CI_PAGES_URL`, never hardcoded per project.

Always use the `/assets/...` form in markdown for anything under the site's `assets/` output, and run `pnpm docs:check` (not just `docmd validate`) before trusting a docs change.

## WaveDrom diagrams

A bus/protocol timing diagram is authored as an ES module exporting a [WaveDrom](https://wavedrom.com/tutorial.html) description, in `docs/wavedrom/<name>.mjs`:

```js
export default {
    signal: [
        { name: 'clk', wave: 'p.......' },
        { name: 'req', wave: '0.1..0..' },
    ],
    head: { text: 'What this diagram claims' },
};
```

`pnpm docs:waves` renders every source into a committed SVG under `docs/markdown/assets/waves/`, wrapped in a padded white background panel - WaveDrom draws dark strokes on nothing, which vanishes on a dark theme. `pnpm docs:waves -- --check` renders into memory and fails on drift, the same contract as any other generated-file check in this project (a code generator, a formatter, a lockfile) - wire it into CI.

Diagrams are committed SVGs, generated at build time, rather than rendered in the reader's browser: no CDN fetch, no JavaScript cost to the reader, and the page works from an offline capture with a scope in the other hand.

`docs/wavedrom/example.mjs` exists because `wavedrom-render.mjs` hard-fails on an empty source directory - a bootstrap's very first `pnpm docs:waves` would look broken with nothing to render. It is disposable scaffolding, not a reference: delete or rename it once a real diagram lands, the same as an `<lib>_config.example.h` once its config is filled in.

## PlantUML diagrams

Architecture, sequence and state diagrams are authored as PlantUML in `docs/plantuml/<name>.puml`, and rendered by `node docs/tools/plantuml-generate-svg.mjs` into committed SVGs under `docs/markdown/assets/diagrams/`.

**The sources live in `docs/plantuml/`, not under `docs/tools/`.** A `.puml` is something an author writes and reads, the same as a markdown page; `tools/` holds only things that execute. Putting authored content in a folder named for tooling is the kind of mistake that reads as correct for exactly as long as nobody new looks at the tree.

**Rendered over HTTP through [Kroki](https://kroki.io), not by a local PlantUML.** PlantUML is Java. Installing a JVM into a docs pipeline to render a handful of diagrams is the wrong trade, and it is the only reason a docs repo would need Java at all. Kroki takes the source by POST and hands back SVG, so the tool needs nothing but Node's own `fetch`.

`KROKI_URL` points it at a self-hosted instance when the public service is not reachable from a runner:

```
KROKI_URL=http://kroki.internal:8000 node docs/tools/plantuml-generate-svg.mjs
```

Requests run four at a time, not all at once. The public instance is a free service running a JVM per request; a burst reads as an intermittent failure rather than as the throttling it actually is.

`--check` renders into memory and fails on any difference, the same drift contract as `wavedrom-render.mjs` and every other generated-file check. Wire it into CI. A successful render **is** the syntax check: Kroki refuses a malformed diagram with the renderer's own message, which is all a `plantuml -checkonly` job ever did.

The SVGs are committed for the same reason the WaveDrom ones are: the artefact the site serves should be visible in a diff, and only this one tool should ever need the network. The docs build and the Pages deploy stay offline.

## Byte and memory layouts

A packed struct, a wire frame, a slot in a pool: a run of fields at known offsets, not a graph of boxes and arrows. Those are authored as [bytefield](https://github.com/Deep-Symmetry/bytefield-svg) in `docs/bytefield/<name>.bytefield` and rendered by `node docs/tools/bytefield-generate-svg.mjs`, through the same Kroki pipeline and the same committed-SVG contract as everything else.

**Reach for it instead of a box-and-arrow renderer whenever the thing being drawn has offsets.** A general diagram tool will happily draw five stacked rectangles, but it cannot say that they are adjacent, in that order, at those addresses - which is the entire content of a layout. bytefield numbers the offsets for you.

```
(defattrs :plain {:font-family "sans-serif" :font-size 12})
(def row-height 34)
(def boxes-per-row 8)

(draw-column-headers)
(draw-box "header" {:span 2})
(draw-box "length" {:span 2})
(draw-box "payload" {:span 4})
```

The source is Clojure forms - that is bytefield-svg's own input language, not a markup of ours, so `(draw-box ...)` and `(defattrs ...)` are its API rather than something to look up here.

@note Set a font colour on the attrs. bytefield's default is black, which disappears on a dark theme; a mid-grey such as `#767676` clears 4.3:1 against both a white and a near-black page, so one committed SVG serves either.

## The scripts, and why they exist

Both ship in `docs/markdown/assets/` and are wired through `customJs` in `docmd.config.js`, in this order:

```js
customJs: ['/assets/mermaid-elk.js', '/assets/diagram-viewer.js'],
```

**`diagram-viewer.js`** gives every diagram pan, zoom, reset and fullscreen. docmd builds those controls for its own mermaid output and nothing else, so a committed SVG referenced as an `<img>` was a fixed picture a reader could not look into. This wraps any `<img>` under `/assets/diagrams/` or `/assets/waves/` **and** mermaid's inline `<svg>`, so one toolkit covers every diagram however it was drawn. It matches on path rather than on "any img", because a photograph or a logo must not become draggable.

**`mermaid-elk.js`** renders mermaid with the ELK layout engine. Since v11 ELK is not in mermaid core - it is `@mermaid-js/layout-elk`, and mermaid only knows about it after `registerLayoutLoaders()`, which docmd never calls. `layout: elk` in a diagram's frontmatter is therefore *silently ignored* on a stock docmd site. It is worth having: a thirty-class diagram came out 1878x3961 under docmd's default dagre - a four-thousand-pixel portrait column - and 2999x2192 through ELK. Rendering here also fixes a second defect, since docmd picks a palette once at first render and never revisits it, so every diagram keeps the old colours after a theme toggle until reload.

What is load-bearing about this pair, and easy to break:

- **`customJs` emits a classic script tag, not a module.** A classic script runs *before* the deferred module docmd renders from, which is the only moment the mermaid source text is still in the DOM. `mermaid-elk.js` claims each block synchronously - copying its text and setting `data-processed="true"`, the flag docmd's own selector skips - and only then awaits its imports. Reordering or deferring it loses the race.
- **Claiming the blocks means docmd never builds its controls for them**, so `mermaid-elk.js` marks its output `docmd-mermaid-rendered` and fires `docmd:diagrams-drawn`; `diagram-viewer.js` listens for that and re-attaches. Without it the controls vanish the first time a reader touches the theme toggle, because the re-render replaces the container's contents and takes the wrapper with it.
- **A fullscreen class does nothing on its own.** Fullscreen is the Fullscreen API; a class only lays the content out once the browser is already there. `max-width` and `max-height` are caps and never enlarge anything - `object-fit: contain` over a 100% box is what actually grows a diagram to fill the screen.
- **`offsetLeft` does not exist on an inline `<svg>`.** An `SVGElement` is not an `HTMLElement`: it returns `undefined`, the arithmetic becomes `NaN`, the browser rejects the whole transform, and zoom dies silently on mermaid while still reporting a perfectly stable anchor. Measure with `getBoundingClientRect()`, and suppress the CSS transition while a wheel is turning so the box being measured is not still moving.

@note These import mermaid and ELK from a CDN at read time, because docmd's own mermaid plugin already does. A site that must work offline should not use mermaid at all - use the committed-SVG renderers, which need the network only when a source changes.

## GitLab Pages deployment

The `pages` job publishes with the `publish:` keyword (GitLab 16.1+, with the path auto-added to `artifacts:` on 17.10+) rather than the older convention of an artifact literally named `public/` at the repository root:

```yaml
pages:
  script:
    - pnpm run docs:build
  publish: docs/public
```

This is what makes nesting the whole docs project under `docs/` (rather than building from the repo root) compatible with Pages at all - the published directory can be any path, any name.

## CI wiring

`docs/docs-ci.yml` is included from the repo's root file:

```yaml
include:
  - local: 'docs/docs-ci.yml'
```

The name is deliberate. A second file called `.gitlab-ci.yml`, hidden inside a subdirectory, reads like a competing pipeline entry point and hides from `ls`; GitLab attaches no meaning to the name of an included file, only to the one at the repo root. The cost is that editors key the GitLab CI schema off `*.gitlab-ci.yml`, so this file gets no completion unless you map it yourself through `yaml.schemas`.

This is a deliberate, narrow exception to the convention of the `ci-pipelines` skill (one domain file per concern, under `.gitlab/ci/`): the docs domain's CI travels *with* the docs project itself, inside `docs/`, so the whole directory - config, tooling, pipeline - stays one portable unit. Every other domain still belongs under `.gitlab/ci/`, as the `ci-pipelines` skill says.

**The consuming pipeline must already hold both of these, or GitLab rejects it at parse time:**

1. A `.manual` hidden job with these keys. `docs/docs-ci.yml` pulls it in with `extends: .manual`, so the job may be defined in any included file or in the root - `extends` is the only reuse mechanism that crosses an `include:` boundary in both directions:
   ```yaml
   .manual:
     when: manual
     interruptible: true
     allow_failure: false
     needs: []
   ```
2. `stages:` listing both `analyse` and `deploy` - the stage names the bundled `docs:validate` and `pages` jobs declare.

**Do not reach for `!reference [.manual, <key>]` here.** It looks like the precise tool - splice a few keys, merge nothing else - and it cannot work: a `!reference` written in an *included* file does not resolve, wherever its target lives, and fails the pipeline with `!reference [".manual", "allow_failure"] could not be found`. The tag resolves within a single file, or from the root file down into an include; never from an include outwards. This bundle shipped the broken form up to 0.15.0 - see the reuse table of the `ci-pipelines` skill.

## See also

- the `ci-pipelines` skill - the general GitLab CI conventions this file's one exception is measured against.
- `formatting.md` - the same copy-verbatim, never-hand-write doctrine, for `.clang-format`.
- `foldering.md` - naming folders after concepts; `docs/tools/` vs `docs/markdown/tools/` is a real-world instance of the naming coincidences that section warns about.
