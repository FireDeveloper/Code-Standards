#!/usr/bin/env node
/**
 * @file PreToolUse hook for Codex: keep each file as it is just before a patch changes it.
 *       Codex hands its hooks the patch text, never the earlier content, so the copy taken here is what the post-edit lint and the end-of-turn check compare
 *       the result with.
 *       Claude Code never starts it: its edit tools report the earlier content themselves.
 *       Best-effort throughout: it prints nothing and never blocks a patch.
 */

const fs = require("fs");
const { beforeSave, turnSnapshot } = require("./hook-io.js");
const { familyOf, projectRoot, inScope } = require("./scope.js");
const { isPatch, patchTargets } = require("./patch.js");

/**
 * Read a file a patch is about to touch.
 * @param {string} file Absolute path of the file.
 * @returns {string|null} Its content; null when it cannot be read, which is the case for a file the patch creates.
 */
function contentOf(file) {
  try {
    return fs.readFileSync(file, "utf8");  // content the patch starts from
  } catch (_e) {  // no such file yet
    return null;  // new file: there is no earlier content
  }
}

/**
 * Handle one PreToolUse payload.
 * @param {object} payload Hook input: `tool_input.command` holds the patch, and `cwd` is the folder its paths are relative to.
 * @note A file the patch deletes or moves away is saved as a turn snapshot here, because the post-edit hook never sees a path that no longer exists.
 */
function handle(payload) {
  //- Input validation
  if (!isPatch(payload) || payload.tool_target_is_remote === true) {  // not a patch, or a patch that runs on another machine
    return;  // reject: nothing here to copy
  }
  const root = projectRoot(payload);  // project folder of the session
  const sessionId = payload.session_id || "";  // keys the copies

  //- Keep every target as it is now
  for (const target of patchTargets(payload.tool_input.command, payload.cwd || root)) {  // each file section of the patch
    const before = contentOf(target.source);  // content the section starts from; null for a file it creates
    if (target.kind !== "delete" && familyOf(target.file) !== null && inScope(target.file, root)) {  // the result is a file the post-edit hook checks
      beforeSave(sessionId, target.file, before);  // hand the earlier content to that hook
    }
    const leaves = target.kind === "delete" || target.file !== target.source;  // true when the patch removes this path
    if (leaves && before !== null && familyOf(target.source) === "c" && inScope(target.source, root)) {  // a C or C++ file of ours is about to go
      turnSnapshot(sessionId, target.source, before);  // the end-of-turn check reads what left with it
    }
  }
}

if (require.main === module) {  // started by the harness, not loaded by a test
  try {
    handle(JSON.parse(fs.readFileSync(0, "utf8")));  // the payload arrives as JSON on stdin
  } catch (_e) {  // unreadable payload or a failed copy: a hook must never stop a patch
  }
  process.exitCode = 0;  // this hook never fails a patch
}

module.exports = { handle };
