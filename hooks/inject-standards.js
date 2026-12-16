#!/usr/bin/env node
// code-standards - SessionStart and SubagentStart hook.
//
// SessionStart: prints the always-on rules to stdout, which Claude Code and Codex both add to the session context.
// This is the "always-on guarantee": unlike a skill (which is model-invoked and may not match), a hook fires every session regardless of the task.
// The text is generated: hooks/core-rules.txt is built by tools/build-role-cards.js from the `## Card: always` sections of the references, so it cannot drift
// from them.
// Keep it SHORT - it enters context in EVERY session, including non-coding ones.
//
// SubagentStart: a subagent starts blank, so it gets one line that points at the implementer card.

const fs = require("fs");
const path = require("path");

const PLUGIN_ROOT = path.join(__dirname, "..");
const CORE_RULES_FILE = path.join(__dirname, "core-rules.txt");
const IMPLEMENTER_CARD = path.join(PLUGIN_ROOT, "skills", "code-standards", "roles", "implementer.md");

// Agent types that never write a file: the card would be dead weight on every step of their loop.
// The first group names Claude Code's built-in agents; the words after it catch read-only roles by name under either harness (Codex has an `explorer` role).
const READ_ONLY_AGENT = /^(Explore|Plan|fork|claude-code-guide|statusline-setup|web-fetch)$|investigator|reviewer|explorer|research/i;

// The text injected when a session starts.
//   source - "startup", "resume", "clear" or "compact"
function sessionText(source) {
  let text = fs.readFileSync(CORE_RULES_FILE, "utf8").trimEnd();
  //? The references write `<plugin root>` for the canonical files (.clang-format, docs/, tools/); this line is what resolves it.
  text += "\nPlugin root: " + PLUGIN_ROOT;
  if (source === "compact") {
    //? A compaction summarized the skill away with the rest of the conversation, and there is no way to mark context non-summarizable.
    text += "\nContext was just compacted: re-invoke the `code-standards` skill before the next edit.";
  }
  return text;
}

// The one line a subagent gets, or null for an agent type that only reads.
function subagentText(agentType) {
  if (READ_ONLY_AGENT.test(agentType || "")) return null;
  return "[code-standards] The team code standard applies to any code or comment you write. Read " + IMPLEMENTER_CARD + " before your first edit.";
}

if (require.main === module) {
  // Defensive: a hook must never break a session.
  // Swallow any error and exit 0.
  try {
    let payload = {};
    try {
      payload = JSON.parse(fs.readFileSync(0, "utf8")) || {};
    } catch (_e) {
      // No JSON payload (best-effort) - fall through as a plain session start.
    }
    if (payload.hook_event_name === "SubagentStart") {
      const text = subagentText(payload.agent_type);
      if (text) {
        process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SubagentStart", additionalContext: text } }) + "\n");
      }
    } else {
      process.stdout.write(sessionText(payload.source || "") + "\n");
    }
  } catch (_e) {
    // Best-effort only - do not throw.
  }
  process.exitCode = 0;
}

module.exports = { sessionText, subagentText };
