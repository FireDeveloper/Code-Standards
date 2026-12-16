#!/usr/bin/env node
// code-standards - shared helpers for the hooks: the report channel, once-per-session claims, the per-turn snapshots and the pre-edit copies.
//
// A PostToolUse hook has exactly ONE channel that reaches the model: a JSON object on stdout carrying hookSpecificOutput.additionalContext.
// stderr from a hook that exits 0 goes to the debug log only - neither the user nor the model ever sees it - so anything a hook wants acted on must go through
// report() / flush().
// Claude Code and Codex read that object the same way.
//
// The harness parses stdout as a single JSON document, so messages are QUEUED and emitted as one object by flush().

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

const queued = [];

// Queue a message for the model's context.
// Nothing is written until flush().
function report(text) {
  if (text) queued.push(text);
}

// Claim a (session, kind, target) key: true the first time, false on every later call.
// With no session id nothing can be tracked, so every call claims - noisy beats silent.
function claimOnce(sessionId, kind, target) {
  if (!sessionId) return true;
  const stamp = stampPath(sessionId, kind, target);
  if (!stamp) return true;
  try {
    fs.writeFileSync(stamp, "", { flag: "wx" }); // exclusive create: fails when the key was claimed before
    return true;
  } catch (e) {
    return !(e && e.code === "EEXIST"); // any other failure means state cannot be tracked - claim rather than stay silent
  }
}

// Queue a message only the first time this (session, kind, target) is seen.
// Returns true if it was queued.
function reportOnce(sessionId, kind, target, text) {
  if (!claimOnce(sessionId, kind, target)) return false;
  report(text);
  return true;
}

// Write everything queued as ONE additionalContext object.
// Safe to call always; silent when nothing was queued (an empty stdout is what a quiet hook looks like).
function flush() {
  if (!queued.length) return;
  try {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: "PostToolUse",
          additionalContext: queued.join("\n"),
        },
      }) + "\n"
    );
  } catch (_e) {
    // Reporting is best-effort - never let it break the session.
  }
  queued.length = 0;
}

// <tmp>/code-standards-<hash>.said - one zero-byte file per claimed key.
// tmp (not the plugin dir) so the OS reclaims them; keys include the session id.
function stampPath(sessionId, kind, target) {
  try {
    const key = crypto
      .createHash("sha1")
      .update(sessionId + "|" + kind + "|" + target)
      .digest("hex")
      .slice(0, 16);
    return path.join(os.tmpdir(), "code-standards-" + key + ".said");
  } catch (_e) {
    return null;
  }
}

//& Turn state - the pre-edit copy of every source file touched this turn.
//
// PostToolUse saves the copy the first time a file is edited in a turn.
// The Stop hook claims the folder, compares each copy with the file on disk, and removes it.
// Keyed by session id, kept in tmp so the OS reclaims it.

function turnDir(sessionId) {
  try {
    const key = crypto.createHash("sha1").update(sessionId || "no-session").digest("hex").slice(0, 16);
    return path.join(os.tmpdir(), "code-standards-turn-" + key);
  } catch (_e) {
    return null;
  }
}

// Save a file's pre-edit content, once per turn.
// `original` is the text before the edit, or null for a file the edit created.
function turnSnapshot(sessionId, file, original) {
  const dir = turnDir(sessionId);
  if (!dir) return;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const name = crypto.createHash("sha1").update(file).digest("hex").slice(0, 16) + ".json";
    fs.writeFileSync(path.join(dir, name), JSON.stringify({ file, original }), { flag: "wx" }); // exclusive create keeps the FIRST copy of the turn
  } catch (_e) {
    // Already saved this turn, or tmp is unwritable - either way the edit must go on.
  }
}

// Take ownership of this turn's snapshots.
// The folder is renamed first, so a subagent still editing starts a fresh one instead of writing into a folder that is being read.
// Returns the claimed folder, or null when no file was touched.
function turnClaim(sessionId) {
  const dir = turnDir(sessionId);
  if (!dir) return null;
  const claimed = dir + "." + process.pid + "." + Date.now();
  try {
    fs.renameSync(dir, claimed);
    return claimed;
  } catch (_e) {
    return null; // nothing was saved this turn
  }
}

// Read every snapshot in a claimed folder as [{ file, original }].
function turnRead(claimed) {
  const snapshots = [];
  let names = [];
  try {
    names = fs.readdirSync(claimed);
  } catch (_e) {
    return snapshots;
  }
  for (const name of names) {
    try {
      const entry = JSON.parse(fs.readFileSync(path.join(claimed, name), "utf8"));
      if (entry && typeof entry.file === "string") snapshots.push(entry);
    } catch (_e) {
      // A half-written snapshot is skipped - that file is not checked this turn.
    }
  }
  return snapshots;
}

// Remove a claimed folder.
function turnDiscard(claimed) {
  if (!claimed) return;
  try {
    fs.rmSync(claimed, { recursive: true, force: true });
  } catch (_e) {
    // tmp reclaims whatever is left.
  }
}

//& Pre-edit copies - a file's content just before a patch.
//
// Codex hands its hooks the patch text, never the file as it was.
// Its PreToolUse hook saves each target here and its PostToolUse hook takes the copy back, so the lint compares the same pair of texts under either harness.
// A later save for the same file replaces the copy; a patch that never ran leaves a copy the next one overwrites.

function beforePath(sessionId, file) {
  try {
    const key = crypto.createHash("sha1").update((sessionId || "no-session") + "|" + file).digest("hex").slice(0, 16);
    return path.join(os.tmpdir(), "code-standards-before-" + key + ".json");
  } catch (_e) {
    return null;
  }
}

// Save a file's content just before an edit.
// `original` is the text, or null for a file that does not exist yet.
function beforeSave(sessionId, file, original) {
  const target = beforePath(sessionId, file);
  if (!target) return;
  try {
    fs.writeFileSync(target, JSON.stringify({ file, original }));
  } catch (_e) {
    // tmp is unwritable - the edit goes on, and the PostToolUse hook finds no copy.
  }
}

// Take back the copy beforeSave() kept, removing it.
// Returns the text, null for a file that did not exist, or undefined when nothing was saved.
function beforeTake(sessionId, file) {
  const target = beforePath(sessionId, file);
  if (!target) return undefined;
  try {
    const entry = JSON.parse(fs.readFileSync(target, "utf8"));
    fs.rmSync(target, { force: true });
    return entry && entry.file === file ? entry.original : undefined;
  } catch (_e) {
    return undefined; // nothing saved, or a half-written copy
  }
}

module.exports = {
  report, reportOnce, claimOnce, flush,
  turnSnapshot, turnClaim, turnRead, turnDiscard,
  beforeSave, beforeTake,
};
