/**
 * @file Tests for hooks/scope.js: which files the hooks may touch, and which lines an edit changed.
 */

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { makeProject } = require("./helpers.js");
const { changedLines, inScope, projectRoot, userCodeRanges, keepInside, familyOf } = require("../../hooks/scope.js");

/**
 * Run a check with one environment variable set, then put the earlier value back.
 * @param {string} name Variable to set.
 * @param {string|undefined} value Value for the duration of the check; undefined removes the variable.
 * @param {function(): void} body The check.
 */
function withEnv(name, value, body) {
  const saved = process.env[name];  // restore point
  if (value === undefined) delete process.env[name];  // the check wants the variable absent
  else process.env[name] = value;  // the check wants this value
  try {
    body();  // run the check
  } finally {
    if (saved === undefined) delete process.env[name];  // no earlier value: remove ours
    else process.env[name] = saved;  // put the earlier value back
  }
}

test("changedLines: an inserted line is found even when an identical line exists elsewhere", () => {
  const before = Array.from({ length: 40 }, (_, i) => "x" + i + ";");  // 40 distinct lines
  before[39] = "break;";  // the twin, far below the edit
  const after = before.slice();  // start from the earlier version
  after.splice(2, 0, "break;");  // insert the same text as line 3
  assert.deepStrictEqual(changedLines(before.join("\n"), after.join("\n")), [3]);  // only the inserted line counts
});

test("changedLines: line endings and re-alignment alone change nothing", () => {
  const lf = "int a = 1;  // seed\nint bb = 2;  // step\n";  // LF version
  const crlfAligned = "int a  = 1;   // seed\r\nint bb = 2;   // step\r\n";  // CRLF, columns re-aligned
  assert.deepStrictEqual(changedLines(lf, crlfAligned), []);  // nothing the edit wrote
});

test("changedLines: a new file is all changed, an unknown original is null", () => {
  assert.deepStrictEqual(changedLines(null, "a;\n\nb;\n"), [1, 3]);  // every non-blank line of a new file
  assert.strictEqual(changedLines(undefined, "a;\n"), null);  // earlier content unknown
});

test("inScope: project files are in; vendored, exempt and outside files are out", () => {
  const dir = makeProject({
    "src/Application/app.c": "",
    "src/Drivers/hal.c": "",
    "src/Libraries/third/.codestyle-ignore": "",
    "src/Libraries/third/lib.c": "",
  });  // a project with user, vendored and exempt code
  assert.strictEqual(inScope(path.join(dir, "src/Application/app.c"), dir), true);  // user code
  assert.strictEqual(inScope(path.join(dir, "src/Drivers/hal.c"), dir), false);  // vendored tree
  assert.strictEqual(inScope(path.join(dir, "src/Libraries/third/lib.c"), dir), false);  // exempt by marker
  const outside = makeProject({ "notes.md": "" });  // a folder that is neither the project nor a repository
  assert.strictEqual(inScope(path.join(outside, "notes.md"), dir), false);  // scratch file
  fs.mkdirSync(path.join(outside, ".git"));  // now it is a repository
  assert.strictEqual(inScope(path.join(outside, "notes.md"), dir), true);  // a file in another repository still counts
});

test("inScope: an agent's own files are never in scope", () => {
  const dir = makeProject({ "plans/plan.md": "", "memories/notes.md": "" });  // stands in for an agent's config folder
  withEnv("CLAUDE_CONFIG_DIR", dir, () => {  // treat the fixture as Claude Code's folder
    assert.strictEqual(inScope(path.join(dir, "plans/plan.md"), dir), false);  // a plan file, even with the session rooted there
  });
  withEnv("CODEX_HOME", dir, () => {  // treat the fixture as Codex's folder
    assert.strictEqual(inScope(path.join(dir, "memories/notes.md"), dir), false);  // a memory file, even with the session rooted there
  });
});

test("projectRoot: Claude Code's variable first, then the session folder Codex reports, then cwd", () => {
  const payload = { cwd: path.resolve("/work/project/src"), workspace_cwd: path.resolve("/work/project") };  // a Codex patch run in a subfolder
  withEnv("CLAUDE_PROJECT_DIR", undefined, () => {  // as under Codex
    assert.strictEqual(projectRoot(payload), path.resolve("/work/project"));  // the session folder, not the subfolder
    assert.strictEqual(projectRoot({ cwd: payload.cwd }), payload.cwd);  // no workspace folder given: cwd is the session folder
  });
  withEnv("CLAUDE_PROJECT_DIR", path.resolve("/claude/project"), () => {  // as under Claude Code
    assert.strictEqual(projectRoot(payload), path.resolve("/claude/project"));  // the harness variable wins
  });
});

test("userCodeRanges: plain file, Cube file, and Cube file with nothing editable", () => {
  assert.deepStrictEqual(userCodeRanges("int a;\n"), []);  // ordinary file
  const cube = "gen();\n/* USER CODE BEGIN 1 */\nmine();\n/* USER CODE END 1 */\ngen();\n";  // one editable line
  assert.deepStrictEqual(userCodeRanges(cube), [[3, 3]]);  // interior of the block
  assert.strictEqual(userCodeRanges("/* USER CODE BEGIN 1 */\n/* USER CODE END 1 */\n"), null);  // empty block only
  assert.deepStrictEqual(keepInside([1, 3, 5], [[3, 3]]), [3]);  // only the interior line survives
});

test("familyOf: extension decides the family", () => {
  assert.strictEqual(familyOf("a/b/crc.C"), "c");  // case-insensitive extension
  assert.strictEqual(familyOf("main.go"), "slash");  // Go is a // language
  assert.strictEqual(familyOf("lib.rs"), "rust");  // Rust has its own doc-comment rule
  assert.strictEqual(familyOf("README.md"), "markdown");  // prose, not source
  assert.strictEqual(familyOf("data.bin"), null);  // not covered
});
