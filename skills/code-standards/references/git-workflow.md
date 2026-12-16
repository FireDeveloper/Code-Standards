# Git workflow

The index and the history belong to the developer. The work ends at the working tree: make the changes, report them, stop.

## Card: always

- Git: do not stage, commit, push, stash or reset unless told in that instance, and then exactly once. No AI attribution in commit messages or PR bodies.

## Card

- Read-only git (`status`, `diff`, `log`, `show`) is always fine.
- When told to stage: one `git add` covering what was asked, then stop. No incremental or repeat staging, and no standing permission.
- A commit message or PR body carries no `Co-Authored-By`, no "Generated with Claude Code" footer and no AI credit, even when a tooling default adds one.
- A submodule is a separate repository: the same rules, and its own explicit instruction.
- An index dirtied by other tooling is reported, not "tidied".

## Staging and committing

Do not run a git command that writes the index or the history unless the user asks for it in that instance:

| Command | Touches | Allowed? |
|---|---|---|
| `git status`, `diff`, `log`, `show`, `blame`, `ls-files`, `rev-parse` | nothing | always |
| `git add`, `git stage`, `git add -p`, `git add -N` | index | only when told |
| `git commit`, `git commit -a`, `git commit <path>`, `git commit --amend` | index and history | only when told |
| `git rm`, `git mv` | index and tree | only when told |
| `git stash`, `git reset`, `git restore --staged`, `git checkout <path>` | index or tree | only when told |
| `git push`, `git tag` | remote or refs | only when told |

Finishing the edits is the whole job. The developer reviews `git status` and `git diff` themselves, and an index they did not create gets in the way of that review.

## Stage once, when told

An instruction to stage authorizes one `git add` covering what was asked for.

- No staging as the work proceeds, and no re-staging after further edits.
- One authorization is not permission for the rest of the session.
- To stage again, ask, or hand the command over: `! git add <paths>`.

The same holds for commits: "commit this" authorizes that commit. A later edit, a new task or a new session needs a new instruction.

## No attribution

A commit message describes the change and nothing else:

- no `Co-Authored-By:` line, for Claude or for any tool;
- no "Generated with Claude Code" footer and no robot-emoji variant;
- no `Assisted-by:`, `Signed-off-by: Claude`, "written by Claude" or "AI-generated".

PR and MR bodies follow the same rule (`gh pr create`, `gh pr edit`, `glab mr create`).

Setting `"attribution": {"commit": "", "pr": ""}` in Claude Code's `settings.json` stops the harness from asking for those lines in the first place.

## Submodules

A module under `Libraries/` may be a separate repository. Everything above applies there per repository, and an edit inside a submodule is a second commit the user has to ask for (`project-structure.md`).

## When something else dirties the index

Editors and other plugins can stage files without anyone asking. If the index holds entries you did not put there, say so. Unstaging them is also the developer's call.
