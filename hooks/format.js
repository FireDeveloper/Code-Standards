#!/usr/bin/env node
/**
 * @file Format step of the post-edit hook: one formatter per kind of file.
 *       The formatter follows the file, never the kind of project the session started in.
 */

const path = require("path");
const { execFileSync } = require("child_process");
const { report, reportOnce } = require("./hook-io.js");
const { formatC } = require("./clang-format.js");

/**
 * Format a Go file in place with gofmt.
 * @param {string} file Path of the edited `.go` file.
 * @param {string} sessionId Session the once-only report is keyed on.
 * @note A missing gofmt is reported once per session; a file gofmt rejects is reported every time, because it does not compile.
 */
function formatGo(file, sessionId) {
  try {
    execFileSync("gofmt", ["-w", file], { stdio: ["ignore", "ignore", "pipe"], timeout: 8000 });  // rewrite the file in gofmt layout
  } catch (e) {  // gofmt is missing, or it rejected the file
    if (e && e.code === "ENOENT") {  // no gofmt on PATH
      reportOnce(sessionId, "nogofmt", process.platform, "[code-standards] gofmt not found; " + path.basename(file) + " was left unformatted. Install Go so gofmt is on PATH.");  // say it once per session
      return;  // unformatted: nothing else can format Go
    }
    const detail = ((e && e.stderr && e.stderr.toString()) || "").trim().split("\n")[0];  // first line of gofmt's own message
    report("[code-standards] gofmt failed on " + path.basename(file) + (detail ? ": " + detail : ""));  // a syntax error the model has to see
  }
}

/**
 * Format an in-scope file with the formatter its language has.
 * @param {string} file Path of the edited file.
 * @param {string} family Language family from `familyOf()`.
 * @param {string} sessionId Session the once-only setup reports are keyed on.
 * @param {string} root Project folder of the session.
 * @note A language with no formatter here is left exactly as written.
 */
function formatFile(file, family, sessionId, root) {
  if (family === "c") {  // C or C++ source
    formatC(file, sessionId, root);  // clang-format with the project's own config
  } else if (path.extname(file).toLowerCase() === ".go") {  // Go source
    formatGo(file, sessionId);  // gofmt owns Go layout
  }
}

module.exports = { formatFile };
