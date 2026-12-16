---
name: docs-site
description: >
  Set up or work on a project's documentation site: docmd with the fixed docs/ layout copied from the plugin's canonical bundle, the CSS theme, WaveDrom, PlantUML and bytefield diagrams, and GitLab Pages deployment. Use when bootstrapping docs/, writing or restructuring a docs page, or wiring the docs CI.
---

# Documentation sites

A project's docs site is docmd plus a fixed `docs/` layout, copied from the canonical bundle at this plugin's root. The session-start block names the plugin root.

## Card

- A docs site is docmd plus the canonical `docs/` bundle copied from the plugin: `cp -r <plugin root>/docs/. <repo root>/docs/` (the trailing `/.` matters; a glob skips dotfiles). Do not hand-write the layout, theme or tooling.
- Fill in the `.example.` placeholders and drop the infix.
- Write each paragraph as one source line: docmd renders with `breaks: true`, so a newline inside a paragraph becomes a `<br>`.
- The wording rules of the `code-standards` skill apply to every page: no count of what the repo contains, in prose, tables and headings alike, and no em or en dash.
- GitLab Pages deploys with `publish:` (16.1 or later). `docs/docs-ci.yml` expects a `.manual` template plus `analyse` and `deploy` stages in the consumer pipeline, reached with `extends`; `!reference` does not resolve from an include.

## Details

`reference.md` beside this file holds the rest. Open it for:

- the bundle's files and the bootstrap steps;
- the docmd builder/validator disagreement and `checkdocs.mjs`;
- WaveDrom, PlantUML and bytefield diagrams;
- GitLab Pages and the CI wiring.
