/**
 * @file Tests that start the hooks as the harness does: payload on stdin, JSON (or nothing) on stdout.
 */

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { REPO, makeProject, newSession, runHook } = require("./helpers.js");
const { turnSnapshot } = require("../../hooks/hook-io.js");

/**
 * Build the payload the harness sends after an edit.
 * @param {string} file Absolute path of the edited file.
 * @param {string|null} original File content before the edit; null for a new file.
 * @param {string} session Session id.
 * @returns {object} PostToolUse hook input.
 */
function editPayload(file, original, session) {
  return { hook_event_name: "PostToolUse", session_id: session, tool_name: "Edit", tool_input: { file_path: file }, tool_response: { filePath: file, originalFile: original } };  // only the fields the hook reads
}

/**
 * Build the payload Codex sends before and after a patch.
 * @param {string} event `PreToolUse` or `PostToolUse`.
 * @param {string} patch Patch text.
 * @param {string} cwd Folder the patch paths are relative to.
 * @param {string} session Session id.
 * @returns {object} Hook input.
 */
function patchPayload(event, patch, cwd, session) {
  return { hook_event_name: event, session_id: session, cwd, tool_name: "apply_patch", tool_use_id: "call-1", tool_target_is_remote: false, tool_input: { command: patch } };  // only the fields the hooks read
}

test("post-edit: one edit gives one report with one line per kind of problem", () => {
  const dir = makeProject({ "app.js": "function f(a) {\n  return a; // done\n}\n" });  // a // language with no formatter
  const out = runHook("post-edit.js", editPayload(path.join(dir, "app.js"), null, newSession()), dir);  // the file was just created
  assert.strictEqual(out.json.hookSpecificOutput.hookEventName, "PostToolUse");  // reaches the model as PostToolUse context
  assert.strictEqual(out.json.hookSpecificOutput.additionalContext, '[code-standards] app.js:\n  label says nothing alone: 2 "done" - say what the line establishes, or the outcome and its cause');  // header plus the single finding
});

test("post-edit: an edit that changes nothing reportable is silent", () => {
  const text = "function f(a) {\n  return a; // done\n}\n";  // the filler label was already there
  const dir = makeProject({ "app.js": text });  // file on disk equals the original
  assert.strictEqual(runHook("post-edit.js", editPayload(path.join(dir, "app.js"), text, newSession()), dir).stdout, "");  // old lines are not re-reported
});

test("post-edit: a file outside every project is left alone", () => {
  const project = makeProject({});  // the session's project
  const elsewhere = makeProject({ "plan.md": "# The four gates\n", "scratch.c": "int a;  // done\n" });  // a scratch folder: no repository, not the project
  const session = newSession();  // one session for both edits
  assert.strictEqual(runHook("post-edit.js", editPayload(path.join(elsewhere, "plan.md"), null, session), project).stdout, "");  // a plan file is not project prose
  assert.strictEqual(runHook("post-edit.js", editPayload(path.join(elsewhere, "scratch.c"), null, session), project).stdout, "");  // no lint and no prompt to copy a .clang-format in
});

test("post-edit: generated lines of a Cube file are never reported", () => {
  const before = "int gen(void) {\n/* USER CODE BEGIN 1 */\n/* USER CODE END 1 */\n}\n";  // an empty user block
  const after = "int gen(void) {\n    int g = 0;  // done\n/* USER CODE BEGIN 1 */\n    int u = 1;  // done\n/* USER CODE END 1 */\n}\n";  // filler in the generated part and in the user block
  const dir = makeProject({ "Core/main.c": after, ".clang-format": "DisableFormat: true\n" });  // a config that leaves the text as written
  const context = runHook("post-edit.js", editPayload(path.join(dir, "Core/main.c"), before, newSession()), dir).json.hookSpecificOutput.additionalContext;  // what the model sees
  assert.match(context, /label says nothing alone: 4 "done" - /);  // the user line, and only it
});

test("turn-verify: a finding blocks once at top level, the follow-up stop passes, and the next turn is checked again", () => {
  const dir = makeProject({ "mod.c": "/**\n * @brief Do it.\n * @param[in] gone No such parameter.\n */\nstatic void mod_do(void) {\n}\n" });  // a doc-block that names a parameter the function lacks
  const file = path.join(dir, "mod.c");  // the file the turn touched
  const session = newSession();  // one session across the turns
  const stop = (active) => runHook("turn-verify.js", { hook_event_name: "Stop", session_id: session, stop_hook_active: active }, dir);  // end a turn

  //- Turn 1: the finding blocks, in the shape the harness reads
  turnSnapshot(session, file, null);  // the turn created the file
  const first = stop(false);  // the turn ends
  assert.strictEqual(first.json.decision, "block");  // top-level decision, not nested
  assert.match(first.json.reason, /mod\.c:1: `mod_do` documents @param gone, which is not a parameter \(none\)/);  // the finding itself
  assert.ok(first.json.reason.length <= 2000 && first.json.reason.split("\n").length <= 20, "reason fits what the harness delivers");  // nothing is cut

  //- The stop that follows the block lets the turn end and clears the turn state
  turnSnapshot(session, file, null);  // the model edited again while fixing
  assert.strictEqual(stop(true).stdout, "");  // never block twice in a row

  //- Turn 2: a new finding blocks; the old one is not raised again
  fs.writeFileSync(file, fs.readFileSync(file, "utf8") + "/**\n * @brief Count.\n */\nstatic int mod_count(void) {\n    return 0;\n}\n");  // adds a function with no @return
  turnSnapshot(session, file, null);  // the next turn touched the file
  const second = stop(false);  // that turn ends
  assert.match(second.json.reason, /`mod_count` returns int but has no @return/);  // the new finding
  assert.doesNotMatch(second.json.reason, /mod_do/);  // each finding is raised once per session
});

test("turn-verify: a clean turn prints nothing", () => {
  const dir = makeProject({ "mod.c": "/**\n * @brief Do it.\n */\nstatic void mod_do(void) {\n}\n" });  // doc-block and signature agree
  const session = newSession();  // fresh session
  turnSnapshot(session, path.join(dir, "mod.c"), null);  // the turn created the file
  assert.strictEqual(runHook("turn-verify.js", { hook_event_name: "Stop", session_id: session, stop_hook_active: false }, dir).stdout, "");  // any output would buy a model turn
});

test("codex patch: each written file is formatted, and only the lines the patch changed are linted", () => {
  const old = "function f(a) {\n  return a; // done\n}\n";  // a filler label that was there before the patch
  const dir = makeProject({ "src/app.js": old, ".clang-format": fs.readFileSync(path.join(REPO, ".clang-format"), "utf8") });  // a project with the canonical config
  const session = newSession();  // one session for both hooks
  const patch = ["*** Begin Patch", "*** Update File: src/app.js", "@@", " }", "+function g(b) {", "+  return b; // likewise", "+}", "*** Add File: src/sensor.c", "+int   sensor_read( int channel ){", "+      return channel+1; // done", "+}", "*** End Patch"].join("\n");  // changes one file and creates another

  //- Before the patch: the pre-edit hook copies what is there and says nothing
  assert.strictEqual(runHook("pre-edit.js", patchPayload("PreToolUse", patch, dir, session), null).stdout, "");  // silent, so the patch is never held up

  //- After the patch: both files are judged in one report
  fs.writeFileSync(path.join(dir, "src/app.js"), old + "function g(b) {\n  return b; // likewise\n}\n");  // what the patch does to the first file
  fs.writeFileSync(path.join(dir, "src/sensor.c"), "int   sensor_read( int channel ){\n      return channel+1; // done\n}\n");  // and the file it creates
  const context = runHook("post-edit.js", patchPayload("PostToolUse", patch, dir, session), null).json.hookSpecificOutput.additionalContext;  // what the model sees
  const hint = " - say what the line establishes, or the outcome and its cause";  // fix hint each of these findings carries
  assert.strictEqual(context, '[code-standards] app.js:\n  label says nothing alone: 5 "likewise"' + hint + '\n[code-standards] sensor.c:\n  label says nothing alone: 2 "done"' + hint);  // the line the patch wrote in app.js, not the old `done` on its line 2; the new file is judged whole
  assert.strictEqual(fs.readFileSync(path.join(dir, "src/sensor.c"), "utf8"), "int sensor_read(int channel) {\n    return channel + 1;  // done\n}\n");  // clang-format ran on the new C file
});

test("codex patch: a file the patch deletes reaches the end-of-turn check through the pre-edit hook", () => {
  const dir = makeProject({
    "src/old.c": "/**\n * @brief Help.\n */\nstatic void old_helper(void) {\n}\n",
    "src/user.c": "//? Kept in step with old_helper(), which owns the table.\nstatic int user_table;  // lookup table index\n",
  });  // a helper, and a comment elsewhere that names it
  const session = newSession();  // one session across the hooks
  const patch = ["*** Begin Patch", "*** Delete File: src/old.c", "*** End Patch"].join("\n");  // removes the helper's file
  runHook("pre-edit.js", patchPayload("PreToolUse", patch, dir, session), null);  // copied while the file still exists
  fs.rmSync(path.join(dir, "src/old.c"));  // what the patch does
  assert.strictEqual(runHook("post-edit.js", patchPayload("PostToolUse", patch, dir, session), null).stdout, "");  // nothing is left to format or lint
  const stop = runHook("turn-verify.js", { hook_event_name: "Stop", session_id: session, cwd: dir, stop_hook_active: false }, null);  // the turn ends
  assert.match(stop.json.reason, /user\.c:1: comment names `old_helper`, which this turn removed from the project/);  // the comment left behind is found
});

test("codex patch: with no pre-edit copy the file is not linted, and the gap is said once", () => {
  const dir = makeProject({ "app.js": "function f(a) {\n  return a; // done\n}\n" });  // the file as the patch left it
  const session = newSession();  // one session for both patches
  const patch = ["*** Begin Patch", "*** Add File: app.js", "+function f(a) {", "+  return a; // done", "+}", "*** End Patch"].join("\n");  // the patch that wrote it
  const context = runHook("post-edit.js", patchPayload("PostToolUse", patch, dir, session), null).json.hookSpecificOutput.additionalContext;  // the pre-edit hook never ran
  assert.match(context, /^\[code-standards\] The pre-edit hook did not run/);  // the gap is named, with the way to close it
  assert.doesNotMatch(context, /label says nothing/);  // no line can be attributed to the patch
  assert.strictEqual(runHook("post-edit.js", patchPayload("PostToolUse", patch, dir, session), null).stdout, "");  // said once per session
});

test("codex patch: a patch run in a subfolder resolves against cwd and is scoped against the session folder", () => {
  const dir = makeProject({ "src/Drivers/hal/hal.c": "int hal;\n", "src/app/app.js": "let a;\n" });  // a vendored folder and an ordinary one
  const session = newSession();  // one session for every hook run
  const inFolder = (folder, patch, event) => ({ ...patchPayload(event, patch, path.join(dir, folder), session), workspace_cwd: dir, parent_tool_use_id: "call-0" });  // as Codex reports a patch its shell tool ran in a subfolder

  //- A vendored folder stays out of scope even when the patch starts inside it
  const vendor = ["*** Begin Patch", "*** Add File: new.c", "+int a;  // done", "*** End Patch"].join("\n");  // a path relative to the vendored folder
  runHook("pre-edit.js", inFolder("src/Drivers/hal", vendor, "PreToolUse"), null);  // before the patch
  fs.writeFileSync(path.join(dir, "src/Drivers/hal/new.c"), "int a;  // done\n");  // what the patch does
  assert.strictEqual(runHook("post-edit.js", inFolder("src/Drivers/hal", vendor, "PostToolUse"), null).stdout, "");  // Drivers/ is judged from the session folder, not from cwd

  //- In an ordinary folder the relative path resolves against cwd
  const own = ["*** Begin Patch", "*** Add File: new.js", "+let b; // done", "*** End Patch"].join("\n");  // a path relative to src/app
  runHook("pre-edit.js", inFolder("src/app", own, "PreToolUse"), null);  // before the patch
  fs.writeFileSync(path.join(dir, "src/app/new.js"), "let b; // done\n");  // what the patch does
  assert.match(runHook("post-edit.js", inFolder("src/app", own, "PostToolUse"), null).json.hookSpecificOutput.additionalContext, /new\.js:\n  label says nothing alone: 1 "done" - /);  // found under src/app and linted
});

test("codex patch: files on another machine are left alone", () => {
  const dir = makeProject({});  // the local session folder
  const session = newSession();  // one session for both hooks
  const patch = ["*** Begin Patch", "*** Add File: app.js", "+let a; // done", "*** End Patch"].join("\n");  // a patch aimed at a remote environment
  const remote = (event) => ({ ...patchPayload(event, patch, dir, session), tool_target_is_remote: true });  // Codex marks the target as remote
  runHook("pre-edit.js", remote("PreToolUse"), null);  // before the patch
  fs.writeFileSync(path.join(dir, "app.js"), "let a; // done\n");  // a local file that only shares the name
  assert.strictEqual(runHook("post-edit.js", remote("PostToolUse"), null).stdout, "");  // neither formatted nor linted
});
