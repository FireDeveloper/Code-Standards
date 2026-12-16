#!/usr/bin/env node
/**
 * @file Patch reading for Codex, whose one edit tool takes a whole patch where the edit tools of Claude Code take one file.
 *       The hooks that run before and after a patch both ask which files it touches.
 */

const path = require("path");

/** Name Codex reports for its edit tool, in `tool_name`. */
const PATCH_TOOL = "apply_patch";

/** Header that opens a file section of a patch, paired with the kind of change the section makes. */
const SECTION_HEADERS = [
  ["*** Add File: ", "add"],
  ["*** Delete File: ", "delete"],
  ["*** Update File: ", "update"],
];

/** Header that gives an update section a new path; it counts only on the line right after the section header. */
const MOVE_HEADER = "*** Move to: ";

/**
 * Tell whether a hook input describes a Codex patch.
 * @param {object} payload Hook input.
 * @returns {boolean} True when the tool is `apply_patch` and the patch text came with it.
 */
function isPatch(payload) {
  return Boolean(payload && payload.tool_name === PATCH_TOOL && payload.tool_input && typeof payload.tool_input.command === "string");  // the patch text travels in `command`
}

/**
 * List the files a patch touches.
 * @param {string} patch Patch text as the tool received it.
 * @param {string} cwd Folder the paths in the patch are relative to.
 * @returns {Array<{kind: string, source: string, file: string}>} One entry per file section, in patch order.
 *          `kind` is `add`, `update` or `delete`; `source` is the absolute path the section names; `file` is where the content ends up, which differs from
 *          `source` only when the section moves the file.
 * @note Follows the Codex parser: a header may be indented anywhere except inside an update section, where an indented header is a context line of the file.
 */
function patchTargets(patch, cwd) {
  const targets = [];  // sections found so far
  let inUpdate = false;  // true while the lines belong to an update section
  let moveAllowed = false;  // true only on the line right after an update header
  for (const raw of patch.split(/\r?\n/)) {  // every line of the patch, in order
    const line = inUpdate ? raw.trimEnd() : raw.trim();  // an update section keeps its leading space: it marks a context line
    const header = SECTION_HEADERS.find(([marker]) => line.startsWith(marker));  // section header this line is, if any
    if (header) {  // a new file section opens here
      const source = path.resolve(cwd, line.slice(header[0].length));  // path the header names, made absolute
      targets.push({ kind: header[1], source, file: source });  // the content stays at that path unless a move follows
      inUpdate = header[1] === "update";  // only an update section carries context lines
      moveAllowed = inUpdate;  // a move may follow an update header directly
      continue;  // header consumed: the next line belongs to its section
    }
    if (moveAllowed && line.startsWith(MOVE_HEADER)) {  // the update section renames its file
      targets[targets.length - 1].file = path.resolve(cwd, line.slice(MOVE_HEADER.length));  // the content ends up at the new path
    }
    moveAllowed = false;  // any other line closes the window for a move
  }
  return targets;  // files the patch touches
}

module.exports = { isPatch, patchTargets };
