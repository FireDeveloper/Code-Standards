---
name: reload
description: >
  Reload the code-standards rules into the current session. Use when asked to reload the code standard, or when its rules were lost from a long session.
---

# Reload the code standard

1. Load the `code-standards` skill. Its `SKILL.md` holds the rules; open a reference only if the work in progress needs it.
2. Reply with one line: the plugin version from `<plugin root>/.claude-plugin/plugin.json`, and that the rules are reloaded. The session-start block names the plugin root; it is the folder that holds `skills/`.

This re-reads the rules from disk. It does not re-register hooks: after the plugin files change, start a new session (in Claude Code, `/reload-plugins` does the same).
