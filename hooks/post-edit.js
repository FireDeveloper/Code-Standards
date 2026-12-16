#!/usr/bin/env node
/**
 * @file PostToolUse hook: format each file the edit wrote, then lint the lines the edit changed.
 *       One process does both, so the lint reads the formatted file and the steps can never overwrite each other.
 *       Claude Code reports one file per call together with its earlier content; Codex reports a patch, whose earlier content the pre-edit hook kept.
 *       Best-effort throughout: it never throws, never blocks an edit, and prints nothing when the changed lines are clean.
 */

const fs = require("fs");
const path = require("path");
const { report, reportOnce, flush, turnSnapshot, beforeTake } = require("./hook-io.js");
const { familyOf, projectRoot, inScope, editableRanges, keepInside, changedLines } = require("./scope.js");
const { formatFile } = require("./format.js");
const { lint } = require("./lint-comments.js");
const { isPatch, patchTargets } = require("./patch.js");

/** Said once per session when a Codex patch arrives with no earlier content to compare it with. */
const NO_COPY_NOTICE = "[code-standards] The pre-edit hook did not run, so patches are formatted but their comments are not checked. Approve every code-standards hook in /hooks.";

/**
 * List the files one tool call wrote, each with its content before the call.
 * @param {object} payload Hook input from either harness.
 * @param {string} root Project folder of the session.
 * @returns {Array<{file: string, original: (string|null|undefined)}>} The written files; `original` is null for a new file and undefined when nothing kept it.
 */
function editsOf(payload, root) {
  //- Codex: one patch names any number of files
  if (isPatch(payload)) {  // the edit is a patch
    if (payload.tool_target_is_remote === true) {  // the patch was applied on another machine
      return [];  // reject: nothing here to read
    }
    const sessionId = payload.session_id || "";  // keys the copies the pre-edit hook kept
    const written = patchTargets(payload.tool_input.command, payload.cwd || root).filter((target) => target.kind !== "delete");  // sections that leave a file behind
    return written.map((target) => ({ file: target.file, original: beforeTake(sessionId, target.file) }));  // each file with its kept copy
  }

  //- Claude Code: one file, and the tool result carries its earlier content
  const file = payload && payload.tool_input && payload.tool_input.file_path;  // file the tool wrote
  if (!file) {  // a tool call that names no file
    return [];  // reject: nothing to format or lint
  }
  const response = payload.tool_response;  // tool result
  return [{ file, original: response && typeof response === "object" ? response.originalFile : undefined }];  // undefined when the tool gave no earlier content
}

/**
 * Format one written file and lint the lines the edit changed in it.
 * @param {string} file Path of the written file; it exists and is in scope.
 * @param {string} family Language family of the file, from `familyOf()`.
 * @param {string|null|undefined} original Its content before the edit; null for a new file, undefined when unknown.
 * @param {string} sessionId Session the once-only reports and the turn folder are keyed on.
 * @param {string} root Project folder of the session.
 * @note Findings are queued through `report()`; the caller flushes them.
 */
function check(file, family, original, sessionId, root) {
  //- Keep the pre-edit copy for the end-of-turn check
  if (family === "c" && original !== undefined) {  // the binding check reads C and C++ only
    turnSnapshot(sessionId, path.resolve(file), original);  // the first copy of the turn is the one kept
  }

  //- Format, then read what is on disk
  formatFile(file, family, sessionId, root);  // layout by the language's own formatter
  const text = fs.readFileSync(file, "utf8");  // content the lint judges

  //- Lint only what the edit changed, and only where editing is allowed
  const ranges = family === "c" ? editableRanges(file, text, root) : [];  // editable interiors of a Cube file; empty for any other file
  const lines = changedLines(original, text);  // lines the edit wrote
  if (lines === null || ranges === null) {  // earlier content unknown, or a Cube file with no editable line
    return;  // skip: nothing can be attributed to this edit
  }
  const changed = keepInside(lines, ranges);  // changed lines the standard applies to
  if (!changed.length) {  // the edit only removed or re-aligned lines
    return;  // clean: nothing to judge
  }
  const findings = lint({ text, original, changed, family });  // one line per kind of problem
  if (findings.length) {  // at least one rule is broken
    report("[code-standards] " + path.basename(file) + ":\n" + findings.join("\n"));  // one report per file
  }
}

/**
 * Handle one PostToolUse payload.
 * @param {object} payload Hook input: a file path with `tool_response.originalFile` from Claude Code, or a patch in `tool_input.command` from Codex.
 * @note Findings are queued through `report()`; the caller flushes them.
 */
function handle(payload) {
  const root = projectRoot(payload);  // project folder of the session
  const sessionId = (payload && payload.session_id) || "";  // keys the once-per-session reports and the turn folder
  for (const { file, original } of editsOf(payload, root)) {  // every file the call wrote
    const family = familyOf(file);  // language family, from the extension
    if (!fs.existsSync(file) || family === null || !inScope(file, root)) {  // the file is gone, its language is unknown, or it is not ours to touch
      continue;  // skip: out of scope
    }
    if (original === undefined && isPatch(payload)) {  // a patch the pre-edit hook never saw
      reportOnce(sessionId, "nocopy", "", NO_COPY_NOTICE);  // a silent gap would look like a clean edit
    }
    check(file, family, original, sessionId, root);  // format, then lint what changed
  }
}

if (require.main === module) {  // started by the harness, not loaded by a test
  try {
    handle(JSON.parse(fs.readFileSync(0, "utf8")));  // the payload arrives as JSON on stdin
  } catch (_e) {  // unreadable payload or a failed check: a hook must never break an edit
  }
  flush();  // emit everything queued as one JSON object
  process.exitCode = 0;  // this hook never fails an edit
}

module.exports = { handle };
