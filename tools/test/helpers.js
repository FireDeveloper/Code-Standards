/**
 * @file Fixtures for the hook tests: a throwaway project folder, and a way to start a hook the way the harness does.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

/** Root of this repository, where the hooks and tools under test live. */
const REPO = path.join(__dirname, "..", "..");

/**
 * Create a temporary project folder holding the given files.
 * @param {object} files Map of project-relative path to file content.
 * @returns {string} Absolute path of the new folder.
 */
function makeProject(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "code-standards-test-"));  // fresh folder, unique per call
  for (const [rel, content] of Object.entries(files)) {  // every fixture file
    const target = path.join(dir, rel);  // where the file goes
    fs.mkdirSync(path.dirname(target), { recursive: true });  // create its folders first
    fs.writeFileSync(target, content);  // write the fixture
  }
  return dir;  // project folder for the test
}

/**
 * Make a session id no other test shares.
 * @returns {string} Random hexadecimal id.
 * @note The hooks key their once-per-session state on it, so a shared id would let tests silence each other.
 */
function newSession() {
  return crypto.randomBytes(8).toString("hex");  // 16 hex digits of randomness
}

/**
 * Run a hook script with a payload on stdin, as the harness does.
 * @param {string} script File name under `hooks/`.
 * @param {object} payload Hook input.
 * @param {string|null} projectDir Folder exported as `CLAUDE_PROJECT_DIR`, as Claude Code does; null to export none, as under Codex.
 * @returns {{stdout: string, json: object|null}} Raw output, and the same output parsed when it is JSON.
 */
function runHook(script, payload, projectDir) {
  const env = { ...process.env };  // the test's own environment
  delete env.CLAUDE_PROJECT_DIR;  // never inherit the folder of a session the tests happen to run in
  if (projectDir !== null) {  // a Claude Code run names its project
    env.CLAUDE_PROJECT_DIR = projectDir;  // the hooks take it as the project folder
  }
  const result = spawnSync("node", [path.join(REPO, "hooks", script)], { input: JSON.stringify(payload), env, encoding: "utf8" });  // run to completion and capture stdout
  let json = null;  // parsed output; stays null for plain text or silence
  try {
    json = JSON.parse(result.stdout);  // hooks answer with one JSON object
  } catch (_e) {  // empty or plain-text output: leave json null
  }
  return { stdout: result.stdout, json };  // both forms, so a test can assert on either
}

module.exports = { REPO, makeProject, newSession, runHook };
