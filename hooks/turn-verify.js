#!/usr/bin/env node
// code-standards - Stop hook: the end-of-turn comment/code binding check.
//
// Every C/C++ file edited this turn had its pre-edit content saved by hooks/post-edit.js (and, for a file a Codex patch removed, by hooks/pre-edit.js).
// When the turn ends this hook compares each copy with the file on disk and runs tools/check-comment-binding.js over what changed.
//
//   findings        -> BLOCK once, with the findings.
//   nothing to say  -> silent.
//
//? A block costs a whole extra model turn (the full context is re-sent), so it is spent on a real defect only.
//? Printing anything on a clean turn would cost the same: Claude Code continues the conversation whenever a Stop hook hands it context.
//? Codex goes further and rejects any Stop output that is not JSON.
//
// One block per turn, and each finding at most once per session: a false positive is argued once, not on every later turn.
// Never throws; a failure here must never trap a session.

const fs = require("fs");
const { claimOnce, turnClaim, turnRead, turnDiscard } = require("./hook-io.js");
const { projectRoot } = require("./scope.js");
const { runTurn, formatFindings } = require("../tools/check-comment-binding.js");

// Claude Code cuts a block reason at 2,000 characters and 20 lines; whatever is past that never reaches the model.
// Codex hands the whole reason over as the next prompt, so the same cap keeps that prompt short.
const REASON_MAX_CHARS = 2000;
const REASON_MAX_LINES = 20;
const HEAD = "[code-standards] Comment/code mismatch in what you just edited:";
const TAIL = "Fix each, or say which is a false positive and why.";

// Decide the outcome of one Stop event: the block reason, or null to let the turn end.
function verify(payload) {
  const sessionId = (payload && payload.session_id) || "";

  // 1. Take this turn's snapshots.
  // A turn that edited no C/C++ file has none.
  const claimed = turnClaim(sessionId);
  if (!claimed) return null;
  const snapshots = turnRead(claimed);
  turnDiscard(claimed);

  // 2. Never block twice in a row: when this stop follows a block, the fixes just made are let through.
  //? The turn state is already cleared above, so the next turn starts clean and is checked again.
  if (payload && payload.stop_hook_active) return null;

  // 3. Check what the turn changed.
  let findings;
  try {
    findings = runTurn(snapshots, projectRoot(payload));
  } catch (_e) {
    return null;
  }

  // 4. Each finding is raised once per session.
  //? Keyed without the line number, so a finding that merely moved is not raised again.
  findings = findings.filter((f) => claimOnce(sessionId, "finding", f.file + "|" + f.message));
  if (!findings.length) return null;

  // 5. Fit the reason into what the harness will actually deliver.
  const list = formatFindings(findings, {
    maxChars: REASON_MAX_CHARS - HEAD.length - TAIL.length - 2,
    maxLines: REASON_MAX_LINES - 2,
  });
  return HEAD + "\n" + list + "\n" + TAIL;
}

if (require.main === module) {
  let reason = null;
  try {
    reason = verify(JSON.parse(fs.readFileSync(0, "utf8")));
  } catch (_e) {
    // Absolute backstop - never let this hook trap the session.
  }
  if (reason) {
    //! `decision` and `reason` are read at the top level only; nested inside hookSpecificOutput they are dropped and the turn just ends.
    try {
      process.stdout.write(JSON.stringify({ decision: "block", reason }) + "\n");
    } catch (_e) {
      // Best-effort only.
    }
  }
  process.exitCode = 0;
}

module.exports = { verify };
