#!/usr/bin/env node
// code-standards - format a touched C/C++ file with the project's .clang-format.
//
// Called by hooks/format.js once the file is known to be in scope.
// It is deliberately conservative and best-effort: it must NEVER throw or block an edit.
//
// The project .clang-format is expected to be a VERBATIM copy of the canonical team config shipped at <pluginRoot>/.clang-format.
// If a project has none, Claude is told to copy that file in (it must never be hand-written as a reduced config); if the project's copy has drifted, that is
// reported and the file is still formatted with the project's own config.
//
// Cube exception: if the file contains `USER CODE BEGIN/END` markers, only the interior lines of those blocks are formatted (clang-format --lines=a:b), never
// the generated skeleton.

const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");
const { report, reportOnce } = require("./hook-io.js");
const { topOf, editableRanges } = require("./scope.js");

// The canonical team config, shipped beside bin/ and hooks/ in the plugin root.
const CANONICAL_CONFIG = path.join(__dirname, "..", ".clang-format");

// Format one in-scope C/C++ file in place.
//   filePath  - the edited file
//   sessionId - keys the once-per-session setup reports
//   root      - the session's project folder
function formatC(filePath, sessionId, root) {
  // 1. Require a .clang-format somewhere up the tree.
  // A C/C++ project without one isn't provisioned yet: auto-format is off and the team style isn't applied, so say so once per session instead of skipping
  // silently forever.
  const configDir = findClangFormatConfig(filePath);
  const haveCanonical = fs.existsSync(CANONICAL_CONFIG);
  if (!configDir) {
    if (haveCanonical) {
      //? The config belongs at the root of the file's own repository; in a workspace that holds several repositories the session folder is the wrong place.
      const target = topOf(filePath, root) || root;
      reportOnce(
        sessionId,
        "noconfig",
        target,
        "[code-standards] No .clang-format above " + path.basename(filePath) + ": auto-formatting is OFF for this project and the file was left unformatted.\n" +
          "Copy the canonical team config VERBATIM:\n" +
          "  " + CANONICAL_CONFIG + "\n  -> " + path.join(target, ".clang-format") + "\n" +
          "Never hand-write a reduced one - only that file carries the full style. Say you are adding it; do not stage or commit."
      );
    }
    return; // Nothing to format against - never invent a config.
  }

  // 2. The project's config must be that canonical file, unmodified.
  // Report drift (once per session) but keep formatting with the project's own config - a mismatch is a thing to fix with the user, not a reason to skip the
  // edit.
  if (haveCanonical) {
    const projectConfig = configFileIn(configDir);
    const difference = projectConfig ? configDifference(projectConfig, CANONICAL_CONFIG) : [];
    if (difference.length) {
      reportOnce(
        sessionId,
        "drift",
        projectConfig,
        "[code-standards] " + projectConfig + " has settings that differ from the canonical team config (" + CANONICAL_CONFIG + "):\n" +
          difference.join("\n") + "\n" +
          "This project formats differently from the team. Report it and offer to sync; do not overwrite it yourself. The edit was still formatted with the project config."
      );
    }
  }

  // 3. Locate a clang-format binary (bundled, then PATH, then VSCode cpptools).
  const binary = findClangFormat();
  if (!binary) {
    // This file opted into clang-format (it's C/C++ with a .clang-format up the tree) but no binary was found - a real, actionable setup gap.
    // Surface it instead of skipping silently, or it looks like "the hook never ran".
    reportOnce(
      sessionId,
      "nobinary",
      process.platform + "-" + process.arch,
      "[code-standards] clang-format not found; skipped auto-format of " +
        path.basename(filePath) +
        ". Install clang-format on PATH or the VS Code C/C++ extension " +
        "(the plugin bundles one for Windows/Linux x64 only)."
    );
    return;
  }

  // 4. Decide scope: whole file, or only USER CODE block interiors (Cube).
  let lineArgs = [];
  try {
    const ranges = editableRanges(filePath, fs.readFileSync(filePath, "utf8"), root);
    if (ranges === null) return; // Generated file with no editable ranges.
    lineArgs = ranges.map((r) => `--lines=${r[0]}:${r[1]}`);
  } catch (_e) {
    return;
  }

  // 5. Format in place. clang-format resolves all --lines against the original file before applying, so multiple ranges are safe in one invocation.
  try {
    execFileSync(binary, ["-i", "--style=file", ...lineArgs, filePath], {
      stdio: ["ignore", "ignore", "pipe"],
      timeout: 8000,
    });
    // Quiet on success - the harness already reports when a hook changes a file, so a per-edit "formatted" line would just be noise.
  } catch (e) {
    // Surface real failures (most often an invalid .clang-format for the running clang-format version).
    // Silent failure here is exactly what makes a broken setup look like the hook was never installed.
    const detail = ((e && e.stderr && e.stderr.toString()) || (e && e.message) || "")
      .trim()
      .split("\n")[0];
    report(
      "[code-standards] clang-format failed on " +
        path.basename(filePath) +
        (detail ? ": " + detail : "") +
        " (check the project .clang-format is valid for your clang-format version)."
    );
  }
}

// Walk up from the file's directory looking for a .clang-format / _clang-format.
function findClangFormatConfig(filePath) {
  let dir = path.dirname(path.resolve(filePath));
  for (;;) {
    if (
      fs.existsSync(path.join(dir, ".clang-format")) ||
      fs.existsSync(path.join(dir, "_clang-format"))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return null; // Reached filesystem root.
    dir = parent;
  }
}

// The actual config file inside a directory findClangFormatConfig() returned.
function configFileIn(dir) {
  for (const name of [".clang-format", "_clang-format"]) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

const MAX_DIFFERENCE_LINES = 6; // settings named in a drift report - enough to see what kind of drift it is

// The settings in which a project config differs from the canonical one, as report lines; an empty list when they hold the same settings.
// Comments, blank lines, line endings and trailing whitespace are dropped first: a reworded note or a Windows checkout (autocrlf) changes no setting.
//? Only a changed setting makes two projects format differently, so only that is drift.
function configDifference(projectFile, canonicalFile) {
  let project;
  let canonical;
  try {
    project = normalizeConfig(fs.readFileSync(projectFile, "utf8")).split("\n");
    canonical = normalizeConfig(fs.readFileSync(canonicalFile, "utf8")).split("\n");
  } catch (_e) {
    return []; // Can't read one of them - don't cry drift on a read error.
  }
  const inProject = new Set(project);
  const inCanonical = new Set(canonical);
  const lines = [
    ...project.filter((l) => !inCanonical.has(l)).map((l) => "  project:   " + l.trim()),
    ...canonical.filter((l) => !inProject.has(l)).map((l) => "  canonical: " + l.trim()),
  ];
  if (lines.length <= MAX_DIFFERENCE_LINES) return lines;
  return lines.slice(0, MAX_DIFFERENCE_LINES).concat("  ... " + (lines.length - MAX_DIFFERENCE_LINES) + " more");
}

// The settings of a config, one per line, with everything that cannot change the formatting removed.
function normalizeConfig(text) {
  return text
    .split(/\r?\n/)
    .map((line) => stripComment(line).replace(/[ \t]+$/, ""))
    .filter((line) => line !== "")
    .join("\n");
}

// Cut a YAML comment off a line.
// A `#` opens a comment only at the start of the line or after whitespace, and never inside a quoted value - a regex setting may hold one.
function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === "\\" && quote === '"') i++; // an escaped character inside a double-quoted value
      else if (ch === quote) quote = null;
    } else if ((ch === '"' || ch === "'") && (i === 0 || /[\s:[,{-]/.test(line[i - 1]))) {
      quote = ch; // a quote opens a value only where a value can start; an apostrophe inside a word is plain text
    } else if (ch === "#" && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i);
    }
  }
  return line;
}

// Find clang-format, preferring the version bundled with this plugin (so the whole team formats with the SAME pinned version), then PATH, then VSCode.
function findClangFormat() {
  const exe = process.platform === "win32" ? "clang-format.exe" : "clang-format";

  // a) Bundled with the plugin: <pluginRoot>/bin/<platform>-<arch>/clang-format.
  //    __dirname is <pluginRoot>/hooks, so the plugin root is one level up.
  const bundled = path.join(
    __dirname,
    "..",
    "bin",
    `${process.platform}-${process.arch}`,
    exe
  );
  if (fs.existsSync(bundled)) {
    // On POSIX the executable bit may be lost (e.g. committed from Windows or extracted without it).
    // Restore it best-effort so execFile can run it.
    if (process.platform !== "win32") {
      try {
        fs.chmodSync(bundled, 0o755);
      } catch (_e) {
        // If chmod fails, execFile fails too and the next candidate is tried.
      }
    }
    return bundled;
  }

  // b) On PATH?
  try {
    execFileSync(exe, ["--version"], { stdio: "ignore", timeout: 4000 });
    return exe;
  } catch (_e) {
    // fall through to VSCode lookup
  }

  // c) VSCode C/C++ extension bundle: ~/.vscode*/extensions/ms-vscode.cpptools-*/LLVM/bin/
  const home = os.homedir();
  const extRoots = [".vscode", ".vscode-insiders", ".vscode-server"].map((d) =>
    path.join(home, d, "extensions")
  );
  let best = null; // { version: [n,n,n], path }
  for (const root of extRoots) {
    let entries;
    try {
      entries = fs.readdirSync(root);
    } catch (_e) {
      continue;
    }
    for (const name of entries) {
      if (!name.startsWith("ms-vscode.cpptools-")) continue;
      const candidate = path.join(root, name, "LLVM", "bin", exe);
      if (!fs.existsSync(candidate)) continue;
      const version = parseVersion(name);
      if (!best || compareVersion(version, best.version) > 0) {
        best = { version, path: candidate };
      }
    }
  }
  return best ? best.path : null;
}

function parseVersion(name) {
  const m = name.match(/cpptools-(\d+)\.(\d+)\.(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
}

function compareVersion(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

module.exports = { formatC, findClangFormat, normalizeConfig, configDifference, CANONICAL_CONFIG };
