# CI pipelines - reference

The rules are in `SKILL.md` beside this file; this page is the detail behind them. `comments.md`, `formatting.md`, `foldering.md` and `git-workflow.md` are references of the `code-standards` skill.

A pipeline is code, and it gets the same treatment as the rest: split by concern, named for what it does, with the logic in files a developer can run. One giant `.gitlab-ci.yml`, or one workflow that does everything, is a defect - nobody can review a job they have to scroll to find.

## Principles (any CI system)

- **An entry file is an index, not a program.** Stages, defaults, shared variables, includes. No job bodies.
- **One file per concern**, named after it. Same discipline as source foldering (`foldering.md`): name the concept, stay flat until nesting is earned.
- **A job is named for what it proves**, `<verb>:<target>` - `lint:format`, `build:stm32g0`, `test:unit`, `package`, `release`. Never `job1`, never named after the tool that happens to run (`run_script`, `docker_thing`).
- **One job, one responsibility.** If the name needs an "and", it is two jobs.
- **Logic lives in scripts, not YAML strings.** A `script:` or `run:` past a couple of lines moves to `ci/scripts/<name>.sh`. A script file can be run locally, shellcheck'd, and diffed; shell buried in YAML block scalars with escaped quotes can be none of those.
- **No copy-pasted jobs.** Shared setup is written once and reused (`extends` in GitLab, a reusable workflow or a composite action in GitHub); a set of targets is a matrix, not near-identical jobs.
- **Every job is reproducible locally.** CI runs the same script the developer runs - a pipeline that can only be tested by pushing is a debugging trap.
- **Fail loud.** No `|| true`, no `allow_failure: true` or `continue-on-error: true` to silence a check that matters, no green pipeline that proves nothing.
- **Pin what a job depends on.** Images, runner labels and actions name a version. `latest` turns a green pipeline red on a day nobody changed the repo.
- **CI never writes to the repo.** No commit-back, no auto-format commits, no tag pushes from a job that was not asked for (`git-workflow.md`).
- **Comments follow the comment rules with `#` tokens** (`comments.md`): `#&` regions, `#-` step headers, `#?` rationale, `#!` a scarce hazard, trailing `#` intent labels, and the same wording rules. If the project runs `yamllint`, set `comments: {require-starting-space: false}`, because the house prefixes (`#&`, `#-`, `#?`) attach directly to the `#`. For GitHub workflows also set `truthy: {check-keys: false}`: yamllint reads the `on:` key as a boolean.

## GitLab CI

### Layout

```
.gitlab-ci.yml            # stages, default, workflow, variables, include - nothing else
.gitlab/ci/
  variables.yml           # shared CI variables, when there are enough to earn a file
  templates.yml           # hidden .job templates (extends targets)
  lint.yml                # format + static analysis
  build.yml               # per-target build matrix
  test.yml                # unit tests, coverage
  package.yml             # artifacts, versioning
  release.yml             # tag -> release
ci/scripts/*.sh           # the actual shell, one file per job step
```

What goes where:

| Belongs in | Contents |
|---|---|
| `.gitlab-ci.yml` | `stages`, `default` (image, `before_script`, `interruptible`, `retry`), `workflow: rules`, shared `variables`, `include` |
| `.gitlab/ci/<domain>.yml` | the jobs of that domain, their `rules`, `needs`, `artifacts`, and the hidden templates only they use |
| `.gitlab/ci/templates.yml` | hidden `.job` templates shared across domains |
| `ci/scripts/<name>.sh` | the shell a job runs; POSIX `sh` unless the job image is known to have bash |

Include the domain files explicitly so the order is visible:

```yaml
include:
  - local: .gitlab/ci/lint.yml     # lint stage
  - local: .gitlab/ci/build.yml    # build stage
```

`include: local:` also accepts wildcards (`.gitlab/ci/*.yml`, `.gitlab/ci/**/*.yml`). Use a glob only when the set is uniform, and know the trade-off: **a file dropped in that folder joins the pipeline silently.**

### Job anatomy

```yaml
build:stm32g0:
  stage: build
  extends: .arm_build                       # toolchain image, cache, artifacts
  needs: ["lint:format"]                     #? start as soon as formatting passed, not the whole stage
  rules:
    - if: '$CI_COMMIT_BRANCH'                # branch pushes
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'  # merge requests
  script:
    - ci/scripts/build_target.sh stm32g0     # build one target
  artifacts:
    paths:
      - build/stm32g0/*.elf                  # the image under test
    reports:
      junit: build/stm32g0/tests.xml         # surfaced in the MR widget
    expire_in: 1 week                        #? artifacts are debugging aids, not storage
```

- `stage` - always explicit.
- `image` - **pinned** (`node:20`, `alpine:3`, a digest). Never `latest`: a green pipeline that turns red because an upstream image moved wastes a day. If a vendor publishes only `latest`, record why with a `#TODO:` next to it.
- `rules` - the only mechanism. `only`/`except` are legacy and do not compose.
- `needs` - build the DAG so independent work runs in parallel.
- `script` - thin; the work lives in `ci/scripts/`.
- `artifacts` - always with `expire_in` (except real release assets), and `reports:` where GitLab can render them.
- `cache` - a real `key` (lockfile hash / toolchain version), never a blanket cache that hides staleness.
- `interruptible: true` in `default:` - superseded pipelines stop instead of burning runners.
- `tags` - required for hardware-in-the-loop jobs, so they land on the runner wired to the board.
- `timeout` - set it where a hang is plausible (flashing, HIL).

### Reuse

- **`extends` + hidden templates.** A key starting with `.` is a template, never scheduled on its own:
  ```yaml
  .arm_build:                                    # hidden template, not a job
    image: registry.example.com/arm-gcc:13.2      # pinned toolchain
    cache:
      key: "arm-gcc-13.2"                         # toolchain-scoped cache
      paths: [".cache/"]
  ```
- **`!reference` splices one keyword** from elsewhere: `script: [!reference [.arm_build, script], ci/scripts/extra.sh]`. **Only from the root `.gitlab-ci.yml`, or within one file.** A `!reference` written in an *included* file does not resolve - not to the root, and not to a sibling include - and rejects the whole pipeline with `!reference [".manual", "allow_failure"] could not be found`. In an included file, use `extends`.
- **`parallel: matrix:`** for target matrices - one job definition, N jobs.
- **`include: component:`** with `spec: inputs` when a pipeline piece is shared across repos; that is a versioned interface, so give the inputs real names and defaults.
- **YAML anchors (`&`/`*`) are banned in split configs.** They do not cross `include` boundaries - they resolve per file and silently produce a different pipeline than intended. `extends` crosses in both directions and is the only mechanism that does.

## GitHub Actions

### Layout

```
.github/workflows/
  checks.yml              # on: pull_request - an index: every job is a `uses:` line
  lint.yml                # on: workflow_call - format + static analysis
  build.yml               # on: workflow_call - per-target build matrix
  test.yml                # on: workflow_call - unit tests, coverage
  release.yml             # on: push tags - validate, package, release
ci/scripts/*.sh           # the actual shell, one file per job step
```

GitHub has no entry file and no `include`. Every file directly under `.github/workflows/` is a pipeline of its own, started by what its `on:` block names; a subfolder is not read. The index is therefore a workflow whose jobs only call other workflows:

```yaml
jobs:
  lint:
    uses: ./.github/workflows/lint.yml     # format + static analysis
  build:
    needs: lint                            # start once the lint jobs passed
    uses: ./.github/workflows/build.yml    # per-target build matrix
```

What goes where:

| Belongs in | Contents |
|---|---|
| a workflow an event starts (`on: pull_request`, `on: push`) | the triggers and their filters, `permissions:`, and the jobs, inline or as `uses:` lines |
| a workflow with `on: workflow_call` | the jobs of one concern, with `inputs:` for what the caller decides |
| `.github/actions/<name>/action.yml` | steps that several jobs repeat, as a composite action |
| `ci/scripts/<name>.sh` | the shell a step runs |

A small pipeline needs no index: one workflow per trigger with its jobs inline, until a job has to run from a second trigger or the file outgrows a screen. Jobs that depend on each other (`needs`) or hand artifacts on stay inside one run; a called workflow is part of its caller's run.

### Job anatomy

```yaml
name: Checks

on:
  pull_request:                            # check a change before it lands

permissions:
  contents: read                           # read the repository, nothing else

jobs:
  build-stm32g0:
    name: "build:stm32g0"                  # the name the checks list shows
    runs-on: ubuntu-24.04                  # pinned runner image
    timeout-minutes: 20                    # minutes before a hung build is cancelled
    steps:
      - uses: actions/checkout@v7          # the commit under test
        with:
          persist-credentials: false       # no step pushes, so no token stays in the clone
      - name: Build the target
        run: ci/scripts/build_target.sh stm32g0    # build one target
      - uses: actions/upload-artifact@v7   # the image under test
        with:
          name: stm32g0-elf                # artifact name
          path: build/stm32g0/*.elf        # the image
          retention-days: 7                # days; artifacts are debugging aids, not storage
```

- A job id takes letters, digits, `-` and `_` only, so the id is `build-stm32g0` and `name:` carries `build:stm32g0`.
- `on` - name the events and filter them (`branches`, `tags`, `paths`). `pull_request` checks a change. `pull_request_target` runs with the base repository's secrets and a token that can write: never check out or run the pull request's code under it.
- `permissions` - at the top of every workflow, the least all jobs need (`contents: read`). A job that needs more asks for it in its own `permissions:`.
- `runs-on` - a versioned label (`ubuntu-24.04`). `ubuntu-latest` moves to the next image on a day nobody changed the repo.
- `uses` - pinned: a major tag for GitHub's own actions (`actions/checkout@v7`), a full commit SHA for anyone else's. A tag can be moved to other code; a SHA cannot.
- `run` - thin; the work lives in `ci/scripts/`. An expression (`${{ ... }}`) is pasted into the script before the shell reads it, so a branch name or a pull request title can inject commands: put the value in `env:` and use the variable.
- `needs` - build the DAG so independent work runs in parallel.
- `concurrency` with `cancel-in-progress: true` - a superseded run stops instead of burning runner minutes.
- `timeout-minutes` - a job may run for six hours by default; set it where a hang is plausible (flashing, HIL).
- `retention-days` - on every uploaded artifact. A release asset is attached to the release, not kept as an artifact.
- Secrets live in the repository or environment settings and reach a step as `${{ secrets.NAME }}` through `env:`. The job token (`github.token`) needs no secret.
- A self-hosted runner, for hardware-in-the-loop jobs, is selected with `runs-on: [self-hosted, <label>]`. Do not attach one to a public repository: a pull request from a fork would run its code on that machine.

### Reuse

- **Reusable workflow** (`on: workflow_call`): whole jobs, called from a job with `uses: ./.github/workflows/<file>.yml` and `with:`. Its `inputs:` are an interface, so give them real names and defaults. The caller's `permissions:` cap what the called jobs may ask for.
- **Composite action** (`.github/actions/<name>/action.yml`): a run of steps, used as one step. Toolchain setup belongs here.
- **`strategy: matrix:`** for target matrices - one job definition, a job per entry.
- Nothing else crosses a file: there is no `include` and no `extends`.

## The embedded job set

A firmware repo's pipeline usually needs all of these:

| Job | Proves |
|---|---|
| `lint:format` | `clang-format --dry-run -Werror` with the canonical config (`formatting.md`) - formatting is not up for debate |
| `lint:static` | cppcheck / clang-tidy findings, gated as errors |
| `lint:comments` | doc-blocks still match their signatures, and no comment names a symbol the project no longer has |
| `build:<target>` | every board/target still compiles, warnings as errors |
| `test:unit` | host-run unit tests (Ceedling/Unity/GoogleTest) + a JUnit report |
| `size` | flash/RAM usage per target, as an artifact - a size regression is a bug |
| `package` | the deliverable is buildable and archived |
| `release` | tag -> release, notes and assets attached |
| `test:hil` | the image runs on real hardware; runner `tags:`, `rules:`-gated to protected branches |

The comment-binding job, ready to paste into `.gitlab/ci/lint.yml`:

```yaml
lint:comments:
  stage: lint
  image: node:20                                        # pinned
  rules:
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'  # check before it lands
  script:
    - node tools/check-comment-binding.js --all         # doc-blocks and comment symbols
```

The same job in a GitHub workflow that runs on pull requests:

```yaml
jobs:
  lint-comments:
    name: "lint:comments"                               # the name the checks list shows
    runs-on: ubuntu-24.04                               # pinned runner image
    steps:
      - uses: actions/checkout@v7                       # the commit under test
      - uses: actions/setup-node@v7                     # Node for the checker
        with:
          node-version: 24                              # pinned to the Node 24 line
      - name: Check doc-blocks and comment symbols
        run: node tools/check-comment-binding.js --all  # exits 1 on a finding
```

(The checker ships with the code-standards plugin; vendor it into the repo or call it from the plugin path the runner has.)

## Smells

| Smell | Fix |
|---|---|
| One `.gitlab-ci.yml` with every job | split by concern into `.gitlab/ci/` |
| One workflow that grew past a screen, or a job pasted into a second workflow | a reusable workflow per concern, called with `uses:` |
| 20 lines of shell inside `script:` | move it to `ci/scripts/<name>.sh` |
| Two jobs differing by one variable | one job + `parallel: matrix:`, or a template + `extends` |
| `only:` / `except:` | `rules:` |
| YAML anchors across included files | `extends` |
| `!reference` inside an included file | `extends` - the tag resolves only from the root, or within one file |
| `image: something:latest` | pin the tag or digest |
| `... || true`, `allow_failure` or `continue-on-error` on a real check | let it fail |
| `artifacts` with no `expire_in`, an upload with no `retention-days` | set one (release assets excepted) |
| Secrets in `variables:` or in a workflow file | masked/protected project variables, repository secrets or a vault |
| `uses: some/action@main` | a major tag for GitHub's own actions, a full commit SHA for anyone else's |
| `runs-on: ubuntu-latest` | a versioned label |
| `${{ github.event... }}` inside `run:` | pass the value through `env:` |
| A workflow with no `permissions:` block | `contents: read` at the top, more only in the job that needs it |
| `pull_request_target` that checks out the pull request | `pull_request` |
| A job that reimplements a local hook | call the same script the hook calls |
| A pipeline only testable by pushing | extract the shell and run it locally |
| Job named `build`, `test1`, `script_run` | name what it proves: `build:stm32g0` |

## See also

- `foldering.md` - the same folder-by-concept discipline for source code.
- `formatting.md` - the canonical `.clang-format` the `lint:format` job enforces.
- `git-workflow.md` - CI never stages, commits, or pushes on its own.
- `comments.md` - the `#` comment system these files use.

This plugin's own pipeline, in its repository, is the worked example: `.github/workflows/validate.yml` checks every pull request, `.github/workflows/release.yml` calls it again before it packages and publishes a tag, and each step's shell is in `ci/scripts/`.
