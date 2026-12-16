---
name: ci-pipelines
description: >
  Write or change a CI pipeline to the team layout, in GitLab CI or GitHub Actions: one concern per file, job shell in ci/scripts/, jobs named for what they prove. Use when editing .gitlab-ci.yml, anything under .gitlab/ci/, .github/workflows/ or ci/scripts/, or when reviewing a pipeline.
---

# CI pipelines

A pipeline is code: split by concern, named for what it does, with its logic in files a developer can run.

## Card

- One concern per file. GitLab: `.gitlab/ci/<concern>.yml`, behind an entry file that is an index (stages, defaults, variables, includes; no job bodies). GitHub: `.github/workflows/<concern>.yml`.
- A job's shell lives in `ci/scripts/<name>.sh` and runs locally.
- Name a job for what it proves: `lint:format`, `build:stm32g0`, `test:unit`. A GitHub job id takes no colon: `lint-format`.
- Pin what a job runs on and what it calls: images, runner labels, actions. No `latest`.
- GitLab: `rules:`, not `only` / `except`. `extends`, not YAML anchors: an anchor does not cross `include`.
- GitHub: a `permissions:` block that grants the least each job needs. An expression reaches a `run:` line through `env:`, never inline. A job two workflows need is a reusable workflow (`workflow_call`), not a copy.
- No `|| true`, `allow_failure` or `continue-on-error` on a real check. Artifacts carry an expiry (`expire_in`, `retention-days`).
- CI does not commit back to the repo.
- Pipeline files follow the comment rules of the `code-standards` skill, with `#` where C uses `//`.

## Details

`reference.md` beside this file holds the principles, then the layout, job anatomy and reuse for GitLab CI and for GitHub Actions, the embedded job set and the list of smells.
