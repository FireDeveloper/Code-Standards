/**
 * @file Tests for tools/check-comment-binding.js: the doc-block checks stay silent on the shapes that used to be misread, and the turn check reports only what
 *       the turn changed.
 */

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { makeProject } = require("./helpers.js");
const { checkDocBlocks, runTurn, formatFindings } = require("../check-comment-binding.js");

/**
 * Check one fixture file and return the finding messages.
 * @param {string} dir Project folder.
 * @param {string} rel Project-relative path of the file.
 * @returns {Array<string>} One message per finding.
 */
function messages(dir, rel) {
  const file = path.join(dir, rel);  // absolute path, as the callers pass it
  return checkDocBlocks(file, fs.readFileSync(file, "utf8")).map((f) => f.message);  // messages only: the line is asserted separately where it matters
}

test("void is recognised behind a storage class or attribute", () => {
  const dir = makeProject({
    "hal.c": "/**\n * @brief Weak hook.\n * @param[in] pin Pin number.\n */\n__weak void hal_hook(int pin) {\n}\n",
    "port.cpp": "/**\n * @brief Send it.\n * @param[in] n Byte count.\n */\nvirtual void send(int n) {\n}\n",
  });  // void functions with a word in front of the type
  assert.deepStrictEqual(messages(dir, "hal.c"), []);  // no missing @return
  assert.deepStrictEqual(messages(dir, "port.cpp"), []);  // no missing @return
});

test("a C++ member keeps its qualifier out of the return type", () => {
  const dir = makeProject({
    "port.cpp": "/**\n * @brief Check a frame.\n * @param[in] len Frame length.\n */\nvoid CheckingHidPort::check_frame(int len) {\n}\n",
  });  // qualified definition, no header beside it
  assert.deepStrictEqual(messages(dir, "port.cpp"), []);  // neither a bogus return type nor a placement finding
});

test("constructors, destructors and unnamed parameters are not treated as documented functions", () => {
  const dir = makeProject({
    "link.hpp": [
      "/**",
      " * @brief Open the link.",
      " * @param[in] port Port number.",
      " */",
      "explicit Link(int port);",
      "/**",
      " * @brief Close the link.",
      " */",
      "virtual ~Link();",
      "/**",
      " * @brief Capture one frame.",
      " */",
      "void capture(const uint8_t*, uint8_t);",
    ].join("\n"),
  });  // a constructor, a destructor, and a prototype with unnamed parameters
  assert.deepStrictEqual(messages(dir, "link.hpp"), []);  // nothing has a return type or a name to check
});

test("a Core file without USER CODE markers is generated from top to bottom", () => {
  const source = "/**\n * @brief Generated.\n * @param None\n */\nvoid SystemInit(void) {\n}\n";  // the generator's own doc style
  const dir = makeProject({ "src/Core/Src/system.c": source, "src/Application/system.c": source });  // identical text placed in a generated tier and in user code
  const check = (rel) => checkDocBlocks(path.join(dir, rel), source, dir).map((f) => f.message);  // tier-aware check
  assert.deepStrictEqual(check("src/Core/Src/system.c"), []);  // not ours
  assert.strictEqual(check("src/Application/system.c").length, 1);  // user code: the stray @param is reported
});

test("placement is reported only when the sibling header declares the function", () => {
  const source = "/**\n * @brief Start it.\n * @return Status.\n */\nint pwm_start(void) {\n    return 0;\n}\n";  // documented public definition
  const withHeader = makeProject({ "pwm.c": source, "pwm.h": "int pwm_start(void);\n" });  // the header declares it
  const alone = makeProject({ "pwm.c": source });  // no header at all
  assert.match(messages(withHeader, "pwm.c").join("\n"), /doc-block on the `pwm_start` definition/);  // the contract belongs in pwm.h
  assert.deepStrictEqual(messages(alone, "pwm.c"), []);  // nowhere else for the contract to live
});

test("@retval: a constant the body never returns is reported; a computed return clears the check", () => {
  const doc = "/**\n * @brief Read it.\n * @return Status.\n * @retval ERR_BUSY Bus busy.\n */\n";  // names a code the body must produce
  const dir = makeProject({
    "a.c": doc + "static int a_read(void) {\n    return STATUS_OK;\n}\n",
    "b.c": doc + "static int b_read(void) {\n    int st = bus_read();\n    return st;\n}\n",
  });  // constant-only returns, then a propagated status
  assert.match(messages(dir, "a.c").join("\n"), /@retval ERR_BUSY, which the body never produces/);  // provably absent
  assert.deepStrictEqual(messages(dir, "b.c"), []);  // the callee may produce it
});

test("generated code in a Cube file is not checked", () => {
  const dir = makeProject({
    "main.c": [
      "/**",
      " * @brief Generated entry.",
      " * @param[in] gone Not a parameter.",
      " */",
      "int main(void) {",
      "/* USER CODE BEGIN 2 */",
      "    run();",
      "/* USER CODE END 2 */",
      "}",
    ].join("\n"),
  });  // a wrong doc-block that the generator owns
  assert.deepStrictEqual(messages(dir, "main.c"), []);  // outside USER CODE: not ours
});

test("runTurn reports a doc-block only when the turn changed its function", () => {
  const stale = "/**\n * @brief Old.\n * @param[in] gone Removed long ago.\n */\nstatic void old_fn(void) {\n}\n";  // drifted before this turn
  const before = stale + "\n/**\n * @brief New.\n */\nstatic void new_fn(void) {\n}\n";  // file as the turn found it
  const after = before.replace("static void new_fn(void) {", "static void new_fn(int extra) {");  // the turn adds a parameter and forgets the doc
  const dir = makeProject({ "mod.c": after });  // file as the turn left it
  const findings = runTurn([{ file: path.join(dir, "mod.c"), original: before }], dir);  // check the turn
  assert.deepStrictEqual(findings.map((f) => f.message), ["`new_fn` parameter extra has no @param"]);  // the old drift is not this turn's business
});

test("runTurn reports a comment that names a symbol the turn removed, and nothing a comment merely quotes", () => {
  const before = "int crc_update(int c) {\n    return c;\n}\n";  // the function before the rename
  const dir = makeProject({
    "crc.c": "int crc_fold(int c) {\n    return c;\n}\n",
    "app.c": "// see crc_update() for the polynomial\n// L_DATA_CON is acknowledged by the stack\nint app(void) {\n    return crc_fold(1);\n}\n",
  });  // renamed in crc.c; app.c still names the old function and quotes a spec term
  const findings = runTurn([{ file: path.join(dir, "crc.c"), original: before }], dir);  // check the turn
  assert.strictEqual(findings.length, 1);  // the spec term never was a project symbol
  assert.match(findings[0].message, /comment names `crc_update`, which this turn removed/);  // the stale reference
  assert.strictEqual(findings[0].file + ":" + findings[0].line, "app.c:1");  // reported where the comment is
});

test("runTurn finishes a file of a few megabytes well inside the Stop hook's timeout", () => {
  const unit = (i) => "/**\n * @brief Handle step " + i + ".\n * @param value Input value.\n * @return Result code.\n */\nint step_" + i + "(int value) {\n    int scaled = value * " + i + ";\n    return scaled + " + i + ";\n}\n\n";  // one documented function
  const text = Array.from({ length: 8000 }, (_, i) => unit(i)).join("") + "/**\n * @brief Last one.\n * @param gone Old name.\n */\nvoid last(int now) {\n}\n";  // clean functions, then one stale doc-block at the very end
  const dir = makeProject({ "big.c": text });  // the turn created the file
  const start = Date.now();  // wall clock, as the harness counts it
  const findings = runTurn([{ file: path.join(dir, "big.c"), original: null }], dir);  // check the turn
  assert.ok(Date.now() - start < 10000, "half the 20 s the hook list allows");  // a check that is quadratic in the file size takes minutes here
  assert.strictEqual(findings[0].line, 80001);  // the line number is still exact at the far end
});

test("formatFindings fits a long list into the limits and counts what it left out", () => {
  const findings = Array.from({ length: 500 }, (_, i) => ({ file: "src/module_" + i + ".c", line: i, message: "`fn` parameter value has no @param" }));  // far more than fits
  const out = formatFindings(findings, { maxChars: 1800, maxLines: 18 });  // the room a block reason has
  assert.ok(out.length <= 1800, "fits the character limit");  // never cut by the harness
  assert.ok(out.split("\n").length <= 18, "fits the line limit");  // never cut by the harness
  assert.match(out, /\.\.\. \d+ more$/);  // says how many were left out
});
