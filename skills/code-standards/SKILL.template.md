---
name: code-standards
description: >
  The team's standard for writing, reviewing and documenting code in any language: the comment system (//& //- //^ //? //! prefixes, a trailing label on every statement line, TODO / BUG / TEST tags), doc comments, naming, function and file structure, plus the C, C++ and STM32Cube specifics. Use before writing, editing, refactoring or reviewing source code.
---

# Code Standards

These rules apply to code in every language; where a language comments with `#`, read `#` for `//`. Match the existing file's style, naming and structure first: the rules decide what is new, they do not rewrite a file's established convention. The block printed at session start stays in force and is not repeated here.

## Comments

<!-- card: comments -->

## Wording

<!-- card: comments:prose -->

## Doc comments

<!-- card: documentation -->

## Naming

<!-- card: naming -->

## Structure

<!-- card: structure -->

## Formatting

<!-- card: formatting -->

## C and C++

<!-- card: documentation:c -->
<!-- card: naming:c -->
<!-- card: structure:c -->
<!-- card: formatting:c -->

## Example

A header:

<!-- example: examples/boot_parameters.h -->

One function of its source file:

<!-- example: examples/boot_parameters.c from "boot_status_te boot_parameters_seal_request(" -->

## Checks that run for you

- After each edit the file is formatted and the lines you changed are linted. A finding names the lines and the fix; act on it.
- At the end of a turn the doc-blocks of what you changed are checked against their signatures. A finding blocks the turn once.
- By hand: `node <plugin root>/tools/check-comment-binding.js --all`. The session-start block names the plugin root; it is the folder that holds `skills/`.

## Read more, when the work reaches it

| Doing this | Read |
|---|---|
| A full review of a file, a diff or a branch | the `review` skill |
| Unsure how a comment rule applies | `references/comments.md` |
| Writing or changing a doc-block | `references/documentation.md` |
| A naming edge case | `references/naming.md` |
| File order, header guards, error returns, packed structs | `references/structure.md` |
| Creating a file, a module or a folder | `references/foldering.md`, `references/project-structure.md` |
| A missing or differing `.clang-format`, or formatting that does not happen | `references/formatting.md` |
| Staging, committing, or an edit inside a submodule | `references/git-workflow.md` |
| Fanning work out to subagents | `references/subagents.md` |
| A documentation site | the `docs-site` skill |
| A CI pipeline | the `ci-pipelines` skill |

Open a reference when the work reaches that topic, not in case it might.
