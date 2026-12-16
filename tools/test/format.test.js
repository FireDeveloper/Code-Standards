/**
 * @file Tests for the format step: what counts as drift from the canonical config, and what formatting a range does to a file's line endings.
 */

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { REPO, makeProject, newSession, runHook } = require("./helpers.js");
const { normalizeConfig, configDifference, findClangFormat, CANONICAL_CONFIG } = require("../../hooks/clang-format.js");

test("drift: comments, blank lines and line endings are not settings", () => {
  const canonical = "ColumnLimit: 0 # V 3.7\n\nLineEnding: DeriveLF # V 16 keeps the file's endings\nCommentPragmas: \"^ IWYU #pragma:\" # V 3.7\n";  // settings with notes
  const reworded = "# team config\r\nColumnLimit: 0 #TODO\r\nLineEnding: DeriveLF\r\nCommentPragmas: \"^ IWYU #pragma:\"\r\n";  // other notes, CRLF, no blank line
  assert.strictEqual(normalizeConfig(reworded), normalizeConfig(canonical));  // both copies reduce to identical settings
  assert.match(normalizeConfig(canonical), /"\^ IWYU #pragma:"/);  // a `#` inside a quoted value is part of the setting
});

test("drift: a changed setting is named in the report lines", () => {
  const dir = makeProject({ "project": "ColumnLimit: 0 # V 3.7\nLineEnding: LF # V 16\n", "canonical": "ColumnLimit: 0\nLineEnding: DeriveLF # V 16\n" });  // one setting apart
  assert.deepStrictEqual(configDifference(path.join(dir, "project"), path.join(dir, "canonical")), ["  project:   LineEnding: LF", "  canonical: LineEnding: DeriveLF"]);  // both sides of the one difference
  assert.deepStrictEqual(configDifference(path.join(dir, "project"), path.join(dir, "project")), []);  // a file never drifts from itself
});

test("line endings: formatting one USER CODE block of a CRLF file leaves every line CRLF", (t) => {
  if (!findClangFormat()) {  // no clang-format on this machine
    t.skip("clang-format is not available");  // nothing to format with
    return;  // skip: the assertion needs a real formatter
  }
  const userLine = "  uint8_t   retries=3;  // attempts left before giving up\r\n";  // the line the edit added, not yet formatted
  const crlf = ["int main(void)", "{", "  /* USER CODE BEGIN 1 */", "  /* USER CODE END 1 */", "  return 0;", "}", ""].join("\r\n");  // a Cube file as CubeMX writes it
  const edited = crlf.replace("  /* USER CODE END 1 */", userLine + "  /* USER CODE END 1 */");  // the CRLF file with the user line inside the block
  const dir = makeProject({ "Core/main.c": edited, ".clang-format": fs.readFileSync(CANONICAL_CONFIG, "utf8") });  // project with the canonical config
  const file = path.join(dir, "Core/main.c");  // the file the edit touched
  runHook("post-edit.js", { session_id: newSession(), tool_input: { file_path: file }, tool_response: { originalFile: crlf } }, dir);  // format and lint the edit
  const after = fs.readFileSync(file, "utf8");  // file as the hook left it
  assert.match(after, /\r\n {2}uint8_t retries = 3; {2}\/\/ attempts left before giving up\r\n/);  // the user line was formatted in place
  assert.match(after, /\r\n {2}\/\* USER CODE END 1 \*\/\r\n {2}return 0;\r\n/);  // the marker and the generated code are untouched
  assert.strictEqual((after.match(/\n/g) || []).length, (after.match(/\r\n/g) || []).length);  // no bare LF anywhere: the file is not mixed
});

test("canonical config: it differs from nothing when compared with a copy that only rewords a note", () => {
  const text = fs.readFileSync(CANONICAL_CONFIG, "utf8");  // the shipped config
  const dir = makeProject({ ".clang-format": text.replace(/# V 16.*$/m, "# V 16 #TODO") });  // a copy with one note reworded
  assert.deepStrictEqual(configDifference(path.join(dir, ".clang-format"), path.join(REPO, ".clang-format")), []);  // a comment is not drift
});
