/**
 * @file Tests for what a harness reads when it installs the plugin: the manifest, the hook list and the skill files.
 *       Claude Code and Codex each accept things the other ignores, so the plugin ships only what both understand.
 */

const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { REPO, makeProject, newSession } = require("./helpers.js");

/** Hook events that both Claude Code and Codex fire. */
const SHARED_EVENTS = ["SessionStart", "SubagentStart", "PreToolUse", "PostToolUse", "Stop"];

/**
 * Read the hook list both harnesses load.
 * @returns {object} Parsed content of `hooks/hooks.json`.
 */
function hookFile() {
  return JSON.parse(fs.readFileSync(path.join(REPO, "hooks", "hooks.json"), "utf8"));  // the single hook list of the plugin
}

test("manifest: the hook list lives in hooks/hooks.json, in the shape both harnesses accept", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO, ".claude-plugin", "plugin.json"), "utf8"));  // the manifest both harnesses read
  assert.strictEqual(manifest.hooks, undefined);  // Codex ignores a hook map written inline, and then loads no hook at all
  assert.deepStrictEqual(Object.keys(hookFile()).filter((key) => key !== "description"), ["hooks"]);  // Codex rejects a hook file with any other top-level key
});

test("hook list: every entry is a command both harnesses run, and its script exists", () => {
  for (const [event, groups] of Object.entries(hookFile().hooks)) {  // every event the plugin listens to
    assert.ok(SHARED_EVENTS.includes(event), event + " is fired by both harnesses");  // an event only one of them knows would be dead under the other
    for (const hook of groups.flatMap((group) => group.hooks)) {  // every handler of that event
      assert.strictEqual(hook.type, "command", event + " handler is a command");  // Codex skips prompt and agent handlers
      const script = /^node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/([\w-]+\.js)"$/.exec(hook.command);  // `CLAUDE_PLUGIN_ROOT` is the variable both harnesses resolve
      assert.ok(script, hook.command + " starts a script under hooks/, with its path quoted");  // an install folder with a space in its path must not split the command
      assert.ok(fs.existsSync(path.join(REPO, "hooks", script[1])), script[1] + " exists");  // a renamed script must not leave a dead entry
    }
  }
});

test("hook list: every hook starts when a folder above the install is an ES module package", () => {
  const above = makeProject({ "package.json": '{ "type": "module" }\n' });  // Node takes the module type from the nearest package.json above a script
  const install = path.join(above, "plugin");  // where the plugin lands under it
  for (const part of ["package.json", "hooks", "tools"]) {  // what the hook scripts load
    fs.cpSync(path.join(REPO, part), path.join(install, part), { recursive: true });  // same layout as an installed copy
  }
  const scripts = new Set(Object.values(hookFile().hooks).flat().flatMap((group) => group.hooks).map((hook) => /hooks\/([\w-]+\.js)/.exec(hook.command)[1]));  // each script the hook list starts
  for (const script of scripts) {  // one start per script
    const result = spawnSync("node", [path.join(install, "hooks", script)], { input: JSON.stringify({ session_id: newSession(), cwd: above }), encoding: "utf8" });  // started as the harness does
    assert.strictEqual(result.stderr, "", script + " starts without an error");  // a load error is printed here
    assert.strictEqual(result.status, 0, script + " exits 0");  // any other code is shown to the user as a failed hook
  }
});

test("hook list: the edit hooks match the edit tools of both harnesses", () => {
  const matched = (event) => hookFile().hooks[event].flatMap((group) => group.matcher.split("|"));  // tool names an event is matched against
  assert.deepStrictEqual(matched("PostToolUse"), ["Write", "Edit", "MultiEdit", "apply_patch"]);  // Claude Code's edit tools, and the Codex patch tool
  assert.deepStrictEqual(matched("PreToolUse"), ["apply_patch"]);  // Claude Code has no tool of that name, so the pre-edit hook runs under Codex only
});

test("skills: each is named after its folder, has a description, and relies on no argument substitution", () => {
  for (const folder of fs.readdirSync(path.join(REPO, "skills"))) {  // every skill the plugin ships
    const text = fs.readFileSync(path.join(REPO, "skills", folder, "SKILL.md"), "utf8");  // the file a harness loads
    const front = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);  // frontmatter block of the skill file
    assert.ok(front, folder + " has frontmatter");  // neither harness lists a skill without it
    assert.match(front[1], new RegExp("^name: " + folder + "$", "m"), folder + " is named after its folder");  // one name under both harnesses
    assert.match(front[1], /^description: /m, folder + " has a description");  // what the model picks the skill by
    assert.doesNotMatch(text, /\$ARGUMENTS/, folder + " uses no argument placeholder");  // Codex does not substitute it
  }
  assert.strictEqual(fs.existsSync(path.join(REPO, "commands")), false);  // Codex turns a command file into an oddly named skill, or drops it
});
