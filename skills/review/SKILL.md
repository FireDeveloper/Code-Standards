---
name: review
description: >
  Review code against the team code standard: compare each trailing label with what its line does, check doc-blocks, prefixes, structure and wording, and leave generated code alone. Use when asked to review code, a file, a diff, a pull request or a merge request.
---

# Review against the code standard

Review the target against the team code standard. Load the `code-standards` skill first; its rules are the checklist. Read its `references/comments.md` for the comment rules in full, and the reference for any other area the change touches (that skill's reading table says which). Every `references/` path below is inside the `code-standards` skill folder.

The target is what the request names: a path, a folder, a diff or a branch. With no target, review the current git diff and working changes.

## Scope

Decide what is in bounds for each file before reading it (`references/project-structure.md`): only inside `USER CODE` markers for a Cube file, nothing under `Drivers/` or `Middlewares/`, nothing under a `.codestyle-ignore` folder. Third-party code under `Libraries/` is still reviewed; say that the developer may apply the findings or exempt the library.

## Passes, in this order

1. **Mechanical.** Run `node <plugin root>/tools/check-comment-binding.js --all`. The session-start block names the plugin root; it is the folder that holds `skills/`. The script settles doc-block against signature, so the rest of the review can go to meaning.
2. **Label against code.** For every trailing label, compare what it claims with what the line does. Report each mismatch and say which side is wrong: fix the code when the execution drifted, fix the label when the intent moved. Treat a mismatch as a candidate bug; these findings lead the report.
3. **Labels that say nothing.** A missing label, a single word, `likewise`, a label that leans on the line above, or one that restates the syntax. Rewrite it to state what the line establishes.
4. **Doc comments.** Placement (the header declaration for a public function, the definition for a `static` one, never both), content against the current signature and behavior, and nothing between the block and its declaration. A `//?` that says what a declaration is becomes that declaration's doc comment.
5. **Prefixes and steps.** A `//^` with fewer than two `//-` beneath it; a header per statement; a step with no header; `//!` used for importance, as a heading, or over several lines; a `//?` whose question you cannot state.
6. **Structure.** A precondition folded into a loop or `if` condition, or invalid input that is not rejected: both are bugs. A layout-mapped struct that is not packed, or a plain one that is. File order, header guards and `extern "C"` (`references/structure.md`).
7. **Wording and characters.** Filler, a count of what the repo contains, a hand-wrapped comment or statement, non-ASCII in source, an em or en dash anywhere.
8. **Whatever else the change touches.** The library API contract and a stale example config (`references/project-structure.md`). A header split from its source, or a folder named after a bucket (`references/foldering.md`): report it with a proposed move, and do not restructure in a review. A missing or differing `.clang-format` (`references/formatting.md`). A pipeline file (the `ci-pipelines` skill).

## Output

Report findings grouped by file, each as location, problem, fix. Apply fixes only to in-scope code. Do not stage or commit.
