#!/usr/bin/env node
/**
 * @file Comment metrics for a C or C++ source tree.
 *       It answers one question without spending a model token: are the comments getting better?
 *       Run it on a project before and after a rule change and compare.
 *       Usage: `node tools/comment-stats.js <path>` prints the table, and `--json` prints the raw numbers.
 */

const fs = require("fs");
const path = require("path");
const { inScope, editableRanges } = require("../hooks/scope.js");
const { scanComments, statementLines, isLabel, labelFault } = require("../hooks/lint-comments.js");
const { walkSources } = require("./check-comment-binding.js");

/** How many of the most repeated labels the table lists. */
const TOP_LABELS = 10;

/** First code line of a declaration that a doc comment, not a `//?`, should describe. */
const DECLARATION = /^(\/\*\*|typedef\b|struct\b|class\b|enum\b|union\b|namespace\b|template\b|using\b|#define\b|(static\s+|inline\s+|extern\s+)*(const|constexpr)\b|[A-Za-z_][\w:<>,\s*&~]*\([^;{}]*\)\s*(const)?\s*[{;])/;

/**
 * Count the comment metrics of one file into the running totals.
 * @param {string} text Whole file content.
 * @param {Array<Array<number>>} ranges Editable `[first, last]` line pairs; an empty list counts every line.
 * @param {object} totals Running totals, updated in place.
 */
function countFile(text, ranges, totals) {
  const lines = text.split(/\r?\n/);  // one entry per source line
  const scan = scanComments(lines);  // code, label and comment text per line
  const needs = statementLines(scan.code);  // lines the standard expects a label on
  const counted = (i) => !ranges.length || ranges.some(([first, last]) => i + 1 >= first && i + 1 <= last);  // true for a line that is ours to judge
  totals.files++;  // one more file read

  for (let i = 0; i < lines.length; i++) {  // every line of the file
    if (!counted(i) || lines[i].trim() === "") {  // generated code, or a blank line
      continue;  // skip: nothing to count
    }
    totals.characters += lines[i].length;  // all characters written on counted lines

    //- Trailing labels
    const label = scan.label[i];  // trailing comment text, or null
    const labelled = isLabel(scan.code[i], label);  // true when that comment is a label
    if (needs[i]) {  // a statement line
      totals.statementLines++;  // one more line that should carry a label
      totals.labelledStatementLines += labelled ? 1 : 0;  // and whether it does
    }
    if (labelled) {  // a label to classify
      totals.labels++;  // one more label
      totals.labelCharacters += label.length + 3;  // the label text plus its `// ` token
      const fault = labelFault(label);  // why the label says nothing alone, if it does
      totals.singleWordLabels += fault === "single" ? 1 : 0;  // one word
      totals.leaningLabels += fault === "leans" ? 1 : 0;  // points at the line above
      totals.shortLabels += label.split(/\s+/).length <= 2 ? 1 : 0;  // two words or fewer
      totals.byLabel.set(label.toLowerCase(), (totals.byLabel.get(label.toLowerCase()) || 0) + 1);  // tally for the most-repeated list
    }

    //- Prefixed comments
    const prefix = (/^\s*\/\/([-^!?&])/.exec(lines[i]) || [])[1];  // prefix character of an own-line comment, if any
    if (prefix === "-") totals.steps++;  // a //- step header
    if (prefix === "^") totals.groups++;  // a //^ group header
    if (prefix === "!") totals.hazards++;  // a //! hazard line
    if (prefix === "?" && !/^\s*\/\/\?/.test(lines[i - 1] || "")) {  // the first line of a //? block
      totals.whyBlocks++;  // one more //? block
      let next = i + 1;  // line after the block, once found
      while (next < lines.length && (/^\s*\/\/\?/.test(lines[next]) || lines[next].trim() === "")) {  // skip the rest of the block and blank lines
        next++;  // keep looking for the code the block sits above
      }
      totals.whyAboveDeclaration += DECLARATION.test((lines[next] || "").trim()) ? 1 : 0;  // the block describes a declaration instead of giving a reason
    }
  }
}

/**
 * Measure every C and C++ source under a folder.
 * @param {string} root Folder to walk; vendored, exempt and generated code is left out.
 * @returns {object} The totals, with `topLabels` as `[label, count]` pairs.
 */
function measure(root) {
  const totals = {
    files: 0, characters: 0, statementLines: 0, labelledStatementLines: 0, labels: 0, labelCharacters: 0,
    singleWordLabels: 0, shortLabels: 0, leaningLabels: 0, steps: 0, groups: 0, hazards: 0, whyBlocks: 0, whyAboveDeclaration: 0,
    byLabel: new Map(),
  };  // every counter starts at zero
  for (const file of walkSources(root)) {  // every C and C++ source below the folder
    if (!inScope(file, root)) {  // exempt by a .codestyle-ignore marker
      continue;  // skip: not ours
    }
    const text = fs.readFileSync(file, "utf8");  // whole file content
    const ranges = editableRanges(file, text, root);  // USER CODE interiors of a Cube file
    if (ranges !== null) {  // null marks a file that is generated from top to bottom
      countFile(text, ranges, totals);  // add this file to the totals
    }
  }
  totals.topLabels = [...totals.byLabel.entries()].sort((a, b) => b[1] - a[1]).slice(0, TOP_LABELS);  // most repeated labels first
  delete totals.byLabel;  // the full tally is not part of the result
  return totals;  // numbers for the table or for JSON
}

/**
 * Lay the totals out as the table a person reads.
 * @param {object} t Totals from `measure()`.
 * @returns {string} Multi-line text.
 */
function format(t) {
  const share = (part, whole) => (whole ? ((100 * part) / whole).toFixed(1) + "%" : "-");  // percentage, or a dash when there is nothing to divide by
  const row = (name, value, pct) => name.padEnd(34) + String(value).padStart(8) + (pct ? pct.padStart(9) : "");  // one aligned table row
  return [
    row("Files", t.files),
    row("Statement lines", t.statementLines),
    row("  with a label", t.labelledStatementLines, share(t.labelledStatementLines, t.statementLines)),
    row("Labels", t.labels),
    row("  a single word", t.singleWordLabels, share(t.singleWordLabels, t.labels)),
    row("  two words or fewer", t.shortLabels, share(t.shortLabels, t.labels)),
    row("  leaning on the line above", t.leaningLabels, share(t.leaningLabels, t.labels)),
    row("Label share of all characters", "", share(t.labelCharacters, t.characters)),
    row("//? blocks", t.whyBlocks),
    row("  above a declaration", t.whyAboveDeclaration, share(t.whyAboveDeclaration, t.whyBlocks)),
    row("//! lines", t.hazards),
    row("//- steps", t.steps),
    row("//^ groups", t.groups),
    "Most repeated labels",
    ...t.topLabels.map(([label, count]) => String(count).padStart(8) + "  " + label),
  ].join("\n");  // one row per line
}

if (require.main === module) {  // started from the command line
  const target = process.argv.slice(2).find((arg) => !arg.startsWith("--"));  // first argument that is not a flag
  if (!target || !fs.existsSync(target)) {  // no folder given, or it does not exist
    process.stderr.write("usage: node tools/comment-stats.js <path> [--json]\n");  // say how to call it
    process.exit(2);  // reject: nothing to measure
  }
  const totals = measure(path.resolve(target));  // walk and count
  process.stdout.write((process.argv.includes("--json") ? JSON.stringify(totals) : format(totals)) + "\n");  // raw numbers or the table
}

module.exports = { measure, format };
