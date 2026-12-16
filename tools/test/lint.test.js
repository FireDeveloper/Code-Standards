/**
 * @file Tests for hooks/lint-comments.js: each check fires on a changed line, stays quiet on its exemptions, and never judges a line the edit left alone.
 */

const test = require("node:test");
const assert = require("node:assert");
const { lint } = require("../../hooks/lint-comments.js");

/**
 * Lint a snippet as if every line of it had just been written.
 * @param {string} text Source text.
 * @param {string} family Language family.
 * @returns {string} The finding lines joined with newlines; empty when the snippet is clean.
 */
function lintAll(text, family) {
  const changed = text.split("\n").map((_, i) => i + 1);  // every line counts as changed
  return lint({ text, original: null, changed, family }).join("\n");  // findings as one string, easy to search
}

test("labels: filler is reported, a real label and a formatter comment are not", () => {
  const text = [
    "namespace knx {",
    "int f(int a) {",
    "    if (a > 3) {  // index past the slot table",
    "        return 1;  // done",
    "    }",
    "    a = a + 1;  // likewise",
    "    int n = a;  // its length",
    "    return a;  // slot claimed",
    "}",
    "}  // namespace knx",
  ].join("\n");  // filler labels on lines 4, 6 and 7 only
  const out = lintAll(text, "c");  // lint the whole snippet
  assert.match(out, /label says nothing alone: 4 "done", 6 "likewise", 7 "its length"/);  // the filler labels, in order
  assert.doesNotMatch(out, /namespace knx"/);  // the closing-brace comment is not a label
  assert.doesNotMatch(out, /no label/);  // every statement line carries one
});

test("labels: a statement line, a field and an enumerator need one; signatures and closers do not", () => {
  const text = [
    "typedef struct {",
    "    uint8_t command;",
    "    uint16_t crc;  // CRC-16 over header and payload",
    "} frame_ts;",
    "typedef enum {",
    "    STATE_IDLE,",
    "    STATE_BUSY = 4,  // a frame is being received",
    "} state_te;",
    "static int f(int a);",
    "static int f(int a) {",
    "    int b = a;",
    "    for (int i = 0; i < b; i++) {",
    "        b--;  // spend one retry",
    "    }",
    "    switch (b) {  // dispatch on the retries left",
    "    case 0:",
    "        break;",
    "    default: {",
    "        b = 1;",
    "    }",
    "    }",
    "    return b;",
    "}",
  ].join("\n");  // unlabelled: field 2, enumerator 6, statements 11, 12, 17, 19 and 22
  assert.match(lintAll(text, "c"), /no label, line: 2, 6, 11, 12, 17, 19 \(\+1 more\)/);  // the prototype, signature, case labels and closers are not listed
});

test("labels: a file that does not use labels is left alone", () => {
  const body = Array.from({ length: 12 }, (_, i) => "    a += " + i + ";");  // 12 unlabelled statements
  const original = ["int f(int a) {", ...body, "    return a;", "}"].join("\n");  // existing file with no label habit
  const text = original.replace("    return a;", "    a *= 2;\n    return a;");  // the edit adds one more unlabelled line
  const out = lint({ text, original, changed: [14], family: "c" }).join("\n");  // lint the added line only
  assert.strictEqual(out, "");  // matching the file comes first
});

test("prefixes: a //! block and a //! heading are reported; Rust doc comments are not", () => {
  const text = "//! First hazard line\n//! second line makes it an explanation\nint a;\n//! Reset before each frame\n//? The accumulator is not cleared.\nint b;";  // a run, then a heading
  const out = lintAll(text, "c");  // C rules
  assert.match(out, /\/\/! block, lines: 1-2/);  // the run
  assert.match(out, /\/\/! as a heading, line: 4/);  // the heading
  assert.strictEqual(lintAll("//! Crate docs.\n//! More crate docs.\nfn main() {}", "rust"), "");  // inner doc comment in Rust
});

test("doc-block: a comment before the declaration is reported; a @file banner is exempt", () => {
  const text = "/**\n * @file a.c\n */\n//& Public Functions\n/**\n * @brief Do it.\n */\n// loose note\nvoid f(void);";  // banner then region, block then loose note
  assert.match(lintAll(text, "c"), /comment between a doc-block and its declaration, line: 8/);  // only the loose note
});

test("wording: filler is reported, and WE stays nameable as a pin", () => {
  const text = "int a;  // we simply clear it in order to start clean\nint b;  // drive WE low before CE";  // filler, then a pin name
  const out = lintAll(text, "c");  // lint both lines
  assert.match(out, /filler wording: 1 "simply", 1 "in order to", 1 "we"/);  // every filler phrase on line 1
  assert.doesNotMatch(out, /2 "we"/);  // the write-enable pin is not first person
});

test("counts: an inventory is reported; a value, an anaphor and a quoted example are not", () => {
  const text = [
    "//? The three bitsets are kept in step.",
    "//? All eight bits are used.",
    "//? All four of them must agree.",
    "//? Write `the bitsets`, never `the three bitsets`.",
  ].join("\n");  // only line 1 counts what the repo holds
  const out = lintAll(text, "c");  // lint the comments
  assert.match(out, /count of what the repo contains: 1 "three bitsets" - /);  // exactly the inventory
});

test("line breaks: early break, long line and two sentences are reported; a dereference is not a doc row", () => {
  const long = "//? " + "word ".repeat(40).trim() + ".";  // one sentence of 203 columns
  const text = ["//? Broken here although", "//? plenty of room was left.", long, "//? One. Two.", "void f(int *p) {", "    *p = 5;  // Store. It. Now", "}"].join("\n");  // each wrap fault once
  const out = lintAll(text, "c");  // lint the snippet
  assert.match(out, /comment broken early, line: 1 - /);  // hand-wrapped mid-sentence
  assert.match(out, /comment over 160 columns, line: 3 - /);  // past the cap
  assert.match(out, /two sentences on one line, line: 4 - /);  // only the comment line, not the dereference on line 6
});

test("statements: a split statement is reported; an aggregate initializer is not", () => {
  const text = "void f(void) {\n    g(1,\n      2);  // feed both halves\n    cfg_ts c = {\n        .a = 1,\n    };\n}";  // one split call, one initializer
  assert.match(lintAll(text, "c"), /statement split across lines, line: 2 \(2 lines\)/);  // the call only
});

test("characters: non-ASCII is reported outside literals only", () => {
  const text = 'int a;  // 25 \u00B0C limit\nconst char *s = "\u00B0C";  // unit suffix shown to the user';  // degree sign in a comment, then in a literal
  const out = lintAll(text, "c");  // lint both lines
  assert.match(out, /non-ASCII character, line: 1 \(U\+00B0\)/);  // the comment
  assert.doesNotMatch(out, /non-ASCII character, line: 1 \(U\+00B0\), 2/);  // the literal is data
});

test("scope: a fault on a line the edit left alone is not reported", () => {
  const text = "int f(void) {\n    return 0;  // done\n}";  // filler label on line 2
  assert.strictEqual(lint({ text, original: text, changed: [], family: "c" }).join("\n"), "");  // nothing changed, nothing said
});

test("markdown: counts and the long dash, outside fences and code spans", () => {
  const text = "# The four gates\n\nUse `the three bitsets` as the bad example \u2014 never in prose.\n\n```\nthe three bitsets\n```\n";  // heading count, quoted count, dash, fenced count
  const out = lintAll(text, "markdown");  // lint the page
  assert.match(out, /count of what the repo contains: 1 "four gates"/);  // the heading
  assert.doesNotMatch(out, /three bitsets/);  // quoted and fenced text is not prose
  assert.match(out, /long dash, line: 3/);  // the em dash
});

test("other // languages: wording and labels are checked, missing labels are not", () => {
  const text = 'func f() int {\n\tx := 1\n\treturn x // done\n}\nconst url = `https://example.org` // basically the home page';  // Go: no label on line 2, filler on 3 and 5
  const out = lintAll(text, "slash");  // lint as a // language
  assert.match(out, /label says nothing alone: 3 "done"/);  // filler label
  assert.match(out, /filler wording: 5 "basically"/);  // the URL in backticks is not a comment
  assert.doesNotMatch(out, /no label/);  // the missing-label check is C and C++ only
});
