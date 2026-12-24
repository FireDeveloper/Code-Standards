# code-standards

A plugin for Claude Code and Codex that loads the team's rules for how to write and document code, in every session, and checks the result after each edit.

## How it works

The rules reach an agent in layers, each paid for only when it is needed:

1. **Session start** (`hooks/inject-standards.js`) prints a short always-on block into every session, whatever the task. It also names the plugin root, which the references write as `<plugin root>`.
2. **The `code-standards` skill** (`skills/code-standards/SKILL.md`) holds the working rules and a worked example. The agent loads it when it writes, edits or reviews code.
3. **References** (`skills/code-standards/references/*.md`) hold the detail, the edge cases and the reasoning. The skill's reading table says which one a task needs.
4. **Role cards** (`skills/code-standards/roles/*.md`) are what a subagent carries in place of the skill.
5. **`docs-site` and `ci-pipelines`** are separate skills, loaded only for that work. So are `review` and `reload`, which a developer asks for by name.

The comment rules apply to every project and every language. Formatting follows the file: clang-format where a `.clang-format` sits above a C or C++ file, gofmt for Go.

### One source for every rule

A rule is written once, in the `## Card` section of the reference that owns it. `tools/build-role-cards.js` assembles those cards into the always-on block (`hooks/core-rules.txt`), `SKILL.md` and the role cards:

```
node tools/build-role-cards.js           # regenerate, and print the size of each generated file
node tools/build-role-cards.js --check   # fail when a generated file is stale or over its size budget (CI)
```

To change a rule, edit the card in its reference, or `SKILL.template.md` for the skill's framing, then regenerate. Never edit a generated file. The size budgets live at the top of the script: text an agent carries on every step is not allowed to grow unnoticed.

### What the hooks do

The hooks are wired in `hooks/hooks.json`, the one place both harnesses read. Codex ignores a hook list written inside `plugin.json`, so none is kept there.

| Hook | Script | What it does |
|---|---|---|
| SessionStart | `hooks/inject-standards.js` | Prints the always-on block. After a compaction it also asks for the skill to be re-invoked. |
| SubagentStart | `hooks/inject-standards.js` | Gives a subagent that can edit files one line naming the implementer card. |
| PreToolUse (Codex `apply_patch`) | `hooks/pre-edit.js` | Keeps each file as it is just before a patch. Claude Code never runs it. |
| PostToolUse (Write, Edit, `apply_patch`) | `hooks/post-edit.js` | Formats each written file, then lints the lines the edit changed. |
| Stop | `hooks/turn-verify.js` | Checks the doc-blocks of what the turn changed; a finding blocks the turn once. |

**The same checks under both harnesses.** Claude Code edits one file per tool call and hands the hook that file's earlier content. Codex edits through `apply_patch`: one patch, any number of files, and the hook gets the patch text only. The pre-edit hook therefore copies every file the patch names before it runs, and the post-edit hook compares against that copy. From there on the format step, the lint and the end-of-turn check are the same code.

**After an edit.** The file is formatted first: C and C++ with the pinned clang-format 22.1.8 bundled under `bin/` and the project's `.clang-format` (only inside `USER CODE` blocks for a Cube file), Go with `gofmt`. The lint then reads the formatted file and judges only the lines the edit changed, so an old file is never re-reported and generated code is left alone. It reports a `//!` block or heading, a comment between a doc-block and its declaration, filler wording, a count of what the repo contains, a hand-wrapped comment or statement, a trailing label that says nothing alone, a statement line with no label (C and C++), and non-ASCII characters. Each finding is one line that names the lines and the fix. The lint never writes a file.

**At the end of a turn.** `tools/check-comment-binding.js` compares each C or C++ file the turn edited with its content before the turn, and checks the doc-blocks of what changed: `@param` against the parameter list, `@return` against the return type, `@retval` against the body, a block left on a definition whose header declares the function, and a comment that still names a symbol the turn removed. A finding blocks the turn once; each finding is raised once per session. A clean turn prints nothing.

The same checker runs over a whole tree by hand or in CI:

```
node tools/check-comment-binding.js --file <path>   # one file
node tools/check-comment-binding.js --all           # whole project (exit 1 on findings)
```

**The canonical `.clang-format`** ships at the plugin root and is copied into every project verbatim. The format step says so when a project has none or has one that differs. See `skills/code-standards/references/formatting.md`.

Files outside the session's project and outside any git repository are left alone, as are `Drivers/`, `Middlewares/` and any folder holding a `.codestyle-ignore`.

## Requirements

- Claude Code with plugin support, or Codex CLI (tested with 0.178.0).
- Node.js on `PATH`. The hooks and tools are zero-dependency Node scripts; CI runs them under Node 22, 24 and 26.

## Install

### Claude Code

```
/plugin marketplace add FireDeveloper/Code-Standards
/plugin install code-standards@code-standards

# ...or from a local clone:
/plugin marketplace add /path/to/Code-Standards
/plugin install code-standards@code-standards
```

Then start a new session. The always-on block ("CODE STANDARDS ...") appears at session start, and the plugin's skills appear in the skill list.

Optional, per developer: set `"attribution": {"commit": "", "pr": ""}` in `~/.claude/settings.json`. Claude Code then stops asking for co-author lines, which the standard forbids anyway.

### Codex

Codex reads the same repository: `.claude-plugin/marketplace.json`, `.claude-plugin/plugin.json`, `hooks/hooks.json` and `skills/`.

```
codex plugin marketplace add FireDeveloper/Code-Standards

# ...or from a local clone:
codex plugin marketplace add /path/to/Code-Standards

codex plugin add code-standards@code-standards
```

Then start `codex`, open `/hooks`, and approve every `code-standards` hook. Codex runs a plugin's hooks only after you approve them, and asks again whenever the plugin's files change. Until then the skills load, but nothing is injected at session start and no edit is formatted or checked.

## Updating an installed copy

```
/plugin marketplace update code-standards        # refresh the catalog from its git remote
/plugin update code-standards@code-standards     # upgrade the installed plugin (<plugin>@<marketplace>)
/reload-plugins                                  # apply it in the current session
```

`/reload-plugins` is what activates changed hooks; a restart also works. Check versions with `/plugin list`.

Under Codex:

```
codex plugin marketplace upgrade code-standards  # refresh a marketplace added from git
codex plugin add code-standards@code-standards   # install the new version over the old one
```

Then approve the hooks again in `/hooks`: an update changes the plugin's files, which withdraws the approval.

## Using it

- **Writing code** needs nothing: the agent loads the skill when it writes or edits code, and the hooks check each edit.
- **Reviewing**: the `review` skill compares each trailing label with what its line does, checks doc-blocks, prefixes and structure, and leaves generated code alone. Ask for a review, or name the skill: `/review [path]` in Claude Code, `$code-standards:review` in Codex.
- **Reloading**: the `reload` skill loads the rules again in a running session (`/reload`, or `$code-standards:reload`). It does not re-register hooks; after changing plugin files start a new session, or run `/reload-plugins` in Claude Code.
- **After a compaction** the session-start hook prints the always-on block again and asks for the skill to be re-invoked.

### Verify it is working

1. Start a session and confirm the "CODE STANDARDS ..." block appears. Where the harness does not display hook output, ask the agent which comment prefixes the team uses.
2. Ask the agent to edit a C file that has a `.clang-format` above it. The file is formatted, and a label such as `// done` draws a `[code-standards]` finding.
3. Give a function a `@param` that names no parameter and end the turn. The turn is blocked once with that finding.

If every hook fails with `require is not defined in ES module scope`, the installed copy is older than 0.26.1 and a folder above it holds a `package.json` with `"type": "module"`. Update the plugin.

If a hook does not fire, open `/hooks`: in Claude Code confirm it is registered (after `/reload-plugins`), in Codex confirm it is approved. A Codex edit that reports "The pre-edit hook did not run" means the PreToolUse hook is still waiting for approval.

## Measuring the result

```
node tools/comment-stats.js <path>
```

prints, for the C and C++ sources under a path: how many statement lines carry a label, how many labels say nothing alone, the most repeated labels, and where the `//?` comments sit. It costs no model tokens. Run it before and after a rule change to see whether the comments got better.

## Developing the plugin

```
node --test tools/test/*.test.js       # hook, lint and checker tests
sh ci/scripts/validate_plugin.sh       # everything CI runs
```

The edit points:

- `skills/code-standards/references/*.md` - the rules. The `## Card` sections are what agents carry.
- `skills/code-standards/SKILL.template.md` - the skill's description, framing and reading table.
- `skills/code-standards/examples/` - the worked example. CI formats, lints and doc-checks it, so it cannot drift from the rules.
- `hooks/lint-comments.js` - the lint checks and their word lists.
- `tools/check-comment-binding.js` - the doc-block checks.
- `.clang-format` - the canonical team config. Changing it changes the style of every project, so review it, bump the version and let developers re-sync.
- `hooks/hooks.json` - which script runs on which event. `tools/test/packaging.test.js` holds it to what both harnesses accept.
- `skills/review/SKILL.md`, `skills/reload/SKILL.md` - the skills a developer asks for by name. They are skills, not command files, so that Codex loads them under the same names.

Propose rule changes through a pull request, and bump `version` in `.claude-plugin/plugin.json` when the rules change.

## Releasing (GitHub Actions)

`.github/workflows/release.yml` cuts a release when a semver tag is pushed:

1. Bump `version` in `.claude-plugin/plugin.json` and merge.
2. Tag that commit `vX.Y.Z` (or `X.Y.Z`) and push the tag.

It validates (manifests parse, scripts compile, tests pass, generated files are current, the example is clean, the bundled clang-format loads the canonical config, and the tag matches the manifest version), packages `code-standards-<tag>.zip`, and creates a GitHub Release with the zip attached and notes from the commit log.

`.github/workflows/validate.yml` runs the same validation on every pull request, once per maintained Node line. A push to a branch starts no run.

## Layout

```
.clang-format              # the canonical team formatting config
.claude-plugin/            # plugin manifest and marketplace listing, read by Claude Code and by Codex
.github/workflows/         # one workflow per pipeline concern
ci/scripts/                # the shell those jobs run
package.json               # marks the scripts as CommonJS, whatever folder the plugin is installed under
bin/                       # pinned clang-format binaries
docs/                      # the canonical docs-site bundle projects copy
hooks/
  hooks.json               # which script runs on which event, for both harnesses
  inject-standards.js      # SessionStart and SubagentStart
  core-rules.txt           # generated: the always-on block
  pre-edit.js              # PreToolUse, Codex only: keep each file as it is before a patch
  post-edit.js             # PostToolUse: format, then lint the changed lines
  patch.js                 # which files a Codex patch touches
  format.js                # formatter per kind of file
  clang-format.js          # clang-format with the project config
  lint-comments.js         # the lint checks
  turn-verify.js           # Stop: the end-of-turn doc-block check
  scope.js                 # which files are ours, which lines changed
  hook-io.js               # report channel, once-per-session claims, turn snapshots, pre-edit copies
tools/
  build-role-cards.js      # generator for core-rules.txt, SKILL.md and the role cards
  check-comment-binding.js # doc-block checker
  comment-stats.js         # comment metrics for a source tree
  test/                    # node --test suites
skills/
  code-standards/
    SKILL.template.md      # hand-written framing
    SKILL.md               # generated
    references/            # the rules, with their cards
    roles/                 # generated role cards
    examples/              # the worked example module
  docs-site/               # SKILL.md and reference.md
  ci-pipelines/            # SKILL.md and reference.md
  review/                  # the review skill
  reload/                  # the reload skill
```
