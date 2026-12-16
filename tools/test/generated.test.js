/**
 * @file Tests for what is generated or shipped as an example: the cards build, the budgets bite, the session-start text is assembled, and the worked example
 *       obeys the rules it illustrates.
 */

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { REPO } = require("./helpers.js");
const { lint } = require("../../hooks/lint-comments.js");
const { checkDocBlocks } = require("../check-comment-binding.js");
const { sessionText, subagentText } = require("../../hooks/inject-standards.js");

/**
 * Run the generator's check against a checkout.
 * @param {string} root Folder holding `skills/` and `hooks/`.
 * @returns {{status: number, stderr: string}} Exit status and what it complained about.
 */
function check(root) {
  const result = spawnSync("node", [path.join(REPO, "tools", "build-role-cards.js"), "--check", "--root", root], { encoding: "utf8" });  // run the real script on that folder
  return { status: result.status, stderr: result.stderr };  // what CI would see
}

/**
 * Copy the generator's inputs and outputs into a scratch folder.
 * @returns {string} Folder that can be edited without touching the repository.
 */
function scratchCheckout() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "code-standards-build-"));  // fresh folder
  fs.cpSync(path.join(REPO, "skills"), path.join(dir, "skills"), { recursive: true });  // cards, template, example and generated skill files
  fs.mkdirSync(path.join(dir, "hooks"));  // home of the generated always-on block
  fs.copyFileSync(path.join(REPO, "hooks", "core-rules.txt"), path.join(dir, "hooks", "core-rules.txt"));  // the block as committed
  return dir;  // scratch checkout
}

test("generator: the committed files are current and within budget", () => {
  assert.strictEqual(check(REPO).status, 0);  // nothing stale in the repository
});

test("generator: an edited card makes the generated files stale", () => {
  const dir = scratchCheckout();  // a copy that may be edited
  const reference = path.join(dir, "skills", "code-standards", "references", "naming.md");  // a reference with a card
  fs.writeFileSync(reference, fs.readFileSync(reference, "utf8").replace("## Card\n\n", "## Card\n\n- A new naming rule.\n"));  // add one rule to its card
  const result = check(dir);  // check the edited copy
  assert.strictEqual(result.status, 1);  // CI would fail
  assert.match(result.stderr, /SKILL\.md is stale/);  // the skill no longer matches the card
  assert.match(result.stderr, /implementer\.md is stale/);  // nor does the role card that carries it
});

test("generator: a card that outgrows its budget fails the check", () => {
  const dir = scratchCheckout();  // a copy that may be edited
  const reference = path.join(dir, "skills", "code-standards", "references", "git-workflow.md");  // owner of an always-on line
  fs.writeFileSync(reference, fs.readFileSync(reference, "utf8").replace("## Card: always\n\n", "## Card: always\n\n- " + "padding ".repeat(200) + "\n"));  // 1,600 characters of new always-on text
  assert.match(check(dir).stderr, /core-rules\.txt is \d+ characters, over its budget of \d+/);  // the growth is named
});

test("session start: the block, the plugin root, and the reload line after a compaction", () => {
  const start = sessionText("startup");  // a fresh session
  assert.match(start, /^CODE STANDARDS /);  // opens with the always-on block
  assert.match(start, /\nPlugin root: \S+$/);  // closes by naming the plugin root
  assert.match(sessionText("compact"), /re-invoke the `code-standards` skill/);  // a compaction asks for the skill to be re-invoked
});

test("subagent start: an editing agent is pointed at its card, a read-only agent gets nothing", () => {
  assert.match(subagentText("general-purpose"), /roles[\\/]implementer\.md before your first edit/);  // the card path
  assert.strictEqual(subagentText("Explore"), null);  // read-only search
  assert.strictEqual(subagentText("caveman:cavecrew-reviewer"), null);  // read-only review
});

test("worked example: it obeys the rules it illustrates", () => {
  for (const name of ["boot_parameters.h", "boot_parameters.c"]) {  // every file of the example module
    const file = path.join(REPO, "skills", "code-standards", "examples", name);  // the example as shipped
    const text = fs.readFileSync(file, "utf8");  // content of the example file
    const changed = text.split("\n").map((_, i) => i + 1);  // judge every line
    assert.deepStrictEqual(lint({ text, original: null, changed, family: "c" }), [], name + " lints clean");  // no comment-rule finding
    assert.deepStrictEqual(checkDocBlocks(file, text), [], name + " doc-blocks match");  // no doc-block finding
  }
});
