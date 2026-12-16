/**
 * @file Tests for hooks/patch.js: which files a Codex patch touches.
 */

const test = require("node:test");
const assert = require("node:assert");
const path = require("path");
const { isPatch, patchTargets } = require("../../hooks/patch.js");

/** Folder the fixture patches are resolved against. */
const CWD = path.resolve("/work/project");

test("patchTargets: add, update, move and delete sections give one target each", () => {
  const patch = ["*** Begin Patch", "*** Add File: src/new.c", "+int a;", "*** Update File: src/old.c", "*** Move to: src/renamed.c", "@@", "-int b;", "+int c;", "*** Delete File: docs/gone.md", "*** End Patch"].join("\n");  // every kind of section
  assert.deepStrictEqual(patchTargets(patch, CWD), [
    { kind: "add", source: path.join(CWD, "src/new.c"), file: path.join(CWD, "src/new.c") },
    { kind: "update", source: path.join(CWD, "src/old.c"), file: path.join(CWD, "src/renamed.c") },
    { kind: "delete", source: path.join(CWD, "docs/gone.md"), file: path.join(CWD, "docs/gone.md") },
  ]);  // in patch order; only the moved file ends up somewhere else
});

test("patchTargets: a header-shaped line inside an update section is file content", () => {
  const patch = ["*** Begin Patch", "*** Update File: notes.md", "@@", " *** Delete File: kept.md", "+*** Add File: quoted.md", "*** End Patch"].join("\n");  // a context line and an added line that quote headers
  assert.deepStrictEqual(patchTargets(patch, CWD).map((target) => target.source), [path.join(CWD, "notes.md")]);  // the section itself, nothing it quotes
});

test("patchTargets: indented headers, CRLF text and an absolute path", () => {
  const elsewhere = path.resolve("/elsewhere/tool.c");  // a path outside the patch folder
  const patch = ["*** Begin Patch", "  *** Add File: a.c", "+int a;", "*** Add File: " + elsewhere, "+int b;", "*** End Patch"].join("\r\n");  // lenient form the Codex parser accepts
  assert.deepStrictEqual(patchTargets(patch, CWD).map((target) => target.file), [path.join(CWD, "a.c"), elsewhere]);  // indentation and line endings are ignored; an absolute path stays as it is
});

test("isPatch: only an apply_patch call that carries its patch text", () => {
  assert.strictEqual(isPatch({ tool_name: "apply_patch", tool_input: { command: "*** Begin Patch" } }), true);  // what Codex sends
  assert.strictEqual(isPatch({ tool_name: "Edit", tool_input: { file_path: "/a.c" } }), false);  // a Claude Code edit
  assert.strictEqual(isPatch({ tool_name: "apply_patch", tool_input: {} }), false);  // no patch text to read
  assert.strictEqual(isPatch(null), false);  // no payload at all
});
