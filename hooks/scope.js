#!/usr/bin/env node
/**
 * @file Scope and change detection shared by the code-standards hooks.
 *       The format step, the lint and the end-of-turn check ask the same things of an edited file: is it ours to touch, and which of its lines did the edit
 *       change.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");

//& Languages

/** Language family per file extension; a file with no entry is neither formatted nor linted. */
const FAMILY_BY_EXT = new Map([
  [".c", "c"], [".h", "c"], [".cpp", "c"], [".hpp", "c"], [".cc", "c"], [".cxx", "c"], [".hxx", "c"], [".inl", "c"], [".ipp", "c"],
  [".go", "slash"], [".js", "slash"], [".mjs", "slash"], [".cjs", "slash"], [".jsx", "slash"], [".ts", "slash"], [".tsx", "slash"], [".java", "slash"], [".cs", "slash"],
  [".rs", "rust"],
  [".md", "markdown"],
]);

/**
 * Name the language family of a file from its extension.
 * @param {string} file Path of the file.
 * @returns {string|null} `c`, `slash`, `rust` or `markdown`; null when the extension is not covered.
 */
function familyOf(file) {
  return FAMILY_BY_EXT.get(path.extname(file).toLowerCase()) || null;  // unknown extension: not ours to check
}

//& Scope

/**
 * Resolve the folder the session works in.
 * @param {object} payload Hook input; `workspace_cwd` or `cwd` is the fallback.
 * @returns {string} Absolute path of the project folder.
 * @note Codex sets `workspace_cwd` when a patch runs in a subfolder: `cwd` is then that subfolder, not the session folder.
 */
function projectRoot(payload) {
  return path.resolve(process.env.CLAUDE_PROJECT_DIR || (payload && (payload.workspace_cwd || payload.cwd)) || process.cwd());  // Claude Code's variable, then the folder in the payload, then the hook's own cwd
}

/**
 * Tell whether a path lies inside a folder.
 * @param {string} file Absolute path to test.
 * @param {string} dir Absolute path of the folder.
 * @returns {boolean} True when the file is below the folder; false for the folder itself.
 */
function isUnder(file, dir) {
  const rel = path.relative(dir, file);  // route from the folder to the file
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);  // inside: the route neither climbs out nor changes drive
}

/**
 * Find the root of the git work tree a file belongs to.
 * @param {string} file Path of the file.
 * @returns {string|null} Folder holding `.git`; null when the file is in no work tree.
 */
function workTreeRoot(file) {
  let dir = path.dirname(path.resolve(file));  // start beside the file
  for (;;) {  // climb until a repository or the filesystem root
    if (fs.existsSync(path.join(dir, ".git"))) {  // a repository starts here
      return dir;  // work tree root found
    }
    const parent = path.dirname(dir);  // folder one level up
    if (parent === dir) {  // the filesystem root has no parent
      return null;  // not in a work tree
    }
    dir = parent;  // continue from the parent
  }
}

/**
 * Find the folder the standard treats as the top of a file's project.
 * @param {string} file Path of the file.
 * @param {string} root Project folder of the session.
 * @returns {string|null} The session folder when the file is inside it, else the file's work tree root; null when it has neither.
 */
function topOf(file, root) {
  const abs = path.resolve(file);  // compare absolute paths only
  return isUnder(abs, root) ? root : workTreeRoot(abs);  // session folder wins; a file elsewhere counts only inside a repository
}

/**
 * Decide whether the hooks may format, lint and check a file.
 * @param {string} file Path of the edited file.
 * @param {string} root Project folder of the session.
 * @returns {boolean} False for the agent's own files, files outside any project, vendored trees and `.codestyle-ignore` trees.
 */
function inScope(file, root) {
  //- An agent's plans, memory and logs are never project files
  const abs = path.resolve(file);  // compare absolute paths only
  const agentDirs = [process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), process.env.CODEX_HOME || path.join(os.homedir(), ".codex")];  // where Claude Code and Codex keep their own files
  if (agentDirs.some((dir) => isUnder(abs, path.resolve(dir)))) {  // a plan, memory or session file
    return false;  // reject: not project content
  }

  //- The file must belong to the session folder or to a repository
  const top = topOf(abs, root);  // folder the remaining checks are relative to
  if (top === null) {  // a scratch file with no project around it
    return false;  // reject: nothing to hold it to
  }

  //- Vendored trees are hands-off
  const rel = path.relative(top, abs).replace(/\\/g, "/");  // project-relative path with forward slashes on every platform
  if (/(^|\/)(Drivers|Middlewares)\//i.test(rel)) {  // vendor HAL or third-party middleware
    return false;  // reject: vendored code
  }

  //- A `.codestyle-ignore` marker exempts its whole folder
  for (let dir = path.dirname(abs); ; dir = path.dirname(dir)) {  // every folder from the file up to the top
    if (fs.existsSync(path.join(dir, ".codestyle-ignore"))) {  // this folder opted out
      return false;  // reject: exempt tree
    }
    if (dir === top || dir === path.dirname(dir)) {  // reached the top, or the filesystem root
      return true;  // in scope: no marker on the way up
    }
  }
}

//& Cube files

/**
 * Locate the editable lines of a Cube-generated file.
 * @param {string} text Whole file content.
 * @returns {Array<Array<number>>|null} Interior `[first, last]` line pairs (1-based) of each `USER CODE` block; an empty list for an ordinary file; null for a
 *          Cube file with no editable line.
 */
function userCodeRanges(text) {
  const lines = text.split(/\r?\n/);  // one entry per source line
  const ranges = [];  // interiors found so far
  let sawMarker = false;  // true once any USER CODE marker is seen
  let openLine = -1;  // 1-based line of the BEGIN still waiting for its END
  for (let i = 0; i < lines.length; i++) {  // every line, in order
    if (/USER CODE BEGIN/.test(lines[i])) {  // a block opens here
      sawMarker = true;  // this is a Cube file
      openLine = i + 1;  // remember where the block opened
    } else if (/USER CODE END/.test(lines[i])) {  // a block closes here
      if (openLine > 0 && openLine + 1 <= i) {  // at least one line sits between the markers
        ranges.push([openLine + 1, i]);  // interior: first line after BEGIN to last line before END
      }
      openLine = -1;  // no block is open any more
    }
  }
  if (!sawMarker) {  // no marker anywhere
    return [];  // ordinary file: every line is editable
  }
  return ranges.length ? ranges : null;  // Cube file: its interiors, or null when every block is empty
}

/**
 * Locate the lines of a file the standard applies to.
 * @param {string} file Path of the file.
 * @param {string} text Whole file content.
 * @param {string} root Project folder of the session.
 * @returns {Array<Array<number>>|null} `[first, last]` line pairs; an empty list when every line applies; null when none does.
 * @note Under `Core/` only `USER CODE` interiors are ours, so a `Core/` file without markers is generated from top to bottom.
 */
function editableRanges(file, text, root) {
  const ranges = userCodeRanges(text);  // interiors, when the file has markers
  if (ranges === null || ranges.length) {  // a Cube file: its interiors, or nothing editable
    return ranges;  // the markers decide
  }
  const top = topOf(file, root) || root;  // folder the tier names are relative to
  const rel = path.relative(top, path.resolve(file)).replace(/\\/g, "/");  // project-relative path with forward slashes
  return /(^|\/)Core\//.test(rel) ? null : ranges;  // no markers: generated when under Core/, ordinary user code anywhere else
}

/**
 * Keep only the lines that fall inside the given ranges.
 * @param {Array<number>} lines 1-based line numbers.
 * @param {Array<Array<number>>} ranges `[first, last]` pairs; an empty list keeps every line.
 * @returns {Array<number>} The lines inside a range.
 */
function keepInside(lines, ranges) {
  if (!ranges.length) {  // no restriction was given
    return lines;  // every line stays
  }
  return lines.filter((n) => ranges.some(([first, last]) => n >= first && n <= last));  // a line stays when some range holds it
}

//& Change detection

/**
 * Reduce a line to the text that matters when comparing two versions.
 * @param {string} line One source line.
 * @returns {string} The line with runs of whitespace collapsed and both ends trimmed.
 */
function normalize(line) {
  return line.replace(/\s+/g, " ").trim();  // alignment and line-ending changes compare as equal
}

/**
 * List the lines of a file that an edit wrote or changed.
 * @param {string|null|undefined} original File content before the edit; null for a new file.
 * @param {string} current File content now.
 * @returns {Array<number>|null} 1-based numbers of the changed lines in `current`, blank lines excluded; null when the earlier content is unknown.
 * @note A line the formatter only re-aligned compares as unchanged.
 */
function changedLines(original, current) {
  //- Without the earlier content nothing can be attributed to the edit
  if (original === undefined) {  // the tool gave no earlier content
    return null;  // unknown: the caller skips the file
  }

  //- Trim the lines both versions share at the start and at the end
  const before = (original || "").split(/\r?\n/).map(normalize);  // earlier version; a new file has none
  const after = current.split(/\r?\n/).map(normalize);  // version on disk
  let head = 0;  // count of identical leading lines
  while (head < before.length && head < after.length && before[head] === after[head]) {  // still identical from the top
    head++;  // one more shared leading line
  }
  let tail = 0;  // count of identical trailing lines
  while (tail < before.length - head && tail < after.length - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) {  // still identical from the bottom
    tail++;  // one more shared trailing line
  }

  //? An identical line elsewhere in the file (a second `break;`) must not hide a new one, so only the middle region is compared.
  const pool = new Map();  // how often each line occurs in the earlier middle region
  for (const line of before.slice(head, before.length - tail)) {  // every earlier line the edit could have touched
    pool.set(line, (pool.get(line) || 0) + 1);  // count this occurrence
  }
  const changed = [];  // 1-based numbers of the lines the edit wrote
  for (let i = head; i < after.length - tail; i++) {  // every current line the edit could have touched
    const line = after[i];  // normalised text of this line
    if (line === "") {  // a blank line carries no finding
      continue;  // skip: nothing to check
    }
    const left = pool.get(line) || 0;  // unused earlier occurrences of the same text
    if (left > 0) {  // the line was already there
      pool.set(line, left - 1);  // use up one earlier occurrence
    } else {
      changed.push(i + 1);  // new text: the edit wrote this line
    }
  }
  return changed;  // lines to lint
}

module.exports = { familyOf, projectRoot, isUnder, workTreeRoot, topOf, inScope, userCodeRanges, editableRanges, keepInside, changedLines };
