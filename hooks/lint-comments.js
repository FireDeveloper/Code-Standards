#!/usr/bin/env node
// code-standards - comment lint: read-only checks over the lines an edit changed.
//
// Called by hooks/post-edit.js after the file was formatted.
// It never writes the file: every problem comes back as one line of text that names the lines and says how to fix them.
//
// Every // language:
//   - a run of //! lines, and //! used as a heading for a //? block,
//   - a comment wedged between a doc-block and the declaration it documents,
//   - filler / AI-prose wording, and a count of what the repo contains ("three bitsets"),
//   - a comment broken early, past the 160-character cap, holding two sentences, or stranding a list marker,
//   - a trailing label that says nothing alone ("done", "likewise"), and non-ASCII characters.
// C and C++ only:
//   - a statement split across lines, and a statement line with no label.
// Markdown gets the counts check and the long-dash check.
//
// Only changed lines are judged, so an old file is never re-reported and generated code is left alone.

const MAX_ITEMS = 6; // items listed per finding line - keeps a bad file from flooding the context

// Wording that pads a comment without saying anything: hedges, filler, first person, throw-away framing, self-praise.
// A comment names the real thing instead.
const BANNED_WORDING = [
  "basically", "simply", "essentially", "in order to", "note that", "as needed",
  "if necessary", "make sure", "ensure that", "utilize", "utilizes", "leverage",
  "seamlessly", "under the hood", "for clarity", "let's", "this function",
  "this variable", "this method", "is responsible for", "handles the", "robust",
  "efficient",
];
const BANNED_RE = BANNED_WORDING.map((p) => ({
  phrase: p,
  re: new RegExp("\\b" + p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i"),
}));
//? Case-sensitive on purpose: `WE` is the write-enable pin on every memory part, and it must stay nameable.
BANNED_RE.push({ phrase: "we", re: /\b[Ww]e\b/ });

// Comments are one sentence per line, wrapped at COMMENT_MAX.
// A break is legal only when the sentence ended or the line reached the cap; any earlier break is a hand-wrap, and no formatter will rejoin it.
const COMMENT_MAX = 160;
const WRAP_PREFIX = /^(\s*)(\/\/[&^!?-]|\/\/)\s?(.*)$/;
const WRAP_DOCBODY = /^\s*\*\s*(.*)$/;
const UNFINISHED = /[^.:;?!]$/;
const RESUMES = /^[a-z(`"'0-9]/;
// A period is a sentence end unless it belongs to an abbreviation or a leading list marker.
const ABBREV = "(?<!\\be\\.g)(?<!\\bi\\.e)(?<!\\bvs)(?<!\\betc)(?<!\\bcf)(?<!\\bal)" +
  "(?<!\\bapprox)(?<!\\bresp)(?<!\\bFig)(?<!\\bNo)";
const TWO_SENTENCES = new RegExp("(?<=[^\\s])(?<!^\\s*\\d+)(?<!^\\s*[a-zA-Z])" + ABBREV + "\\. +[A-Z\"`'(]");
// A list item whose text was split away, leaving the marker stranded on its own line.
const ORPHAN_MARKER = /^\s*(?:\/\/[&^!?-]?|\*)\s*(?:\d+[a-z]?|[a-zA-Z])[.)]\s*$/;

// A line ending in "{" is an aggregate initializer and a line ending in "\\" is a macro; both are deliberately multi-line and exempt from the split-statement
// check.
const STMT_EXEMPT_TAIL = /[{\\]\s*$/;

const COUNT_WORD =
  "\\b(?:seventeen|thirteen|fourteen|eighteen|nineteen|fifteen|sixteen|seventy|" +
  "eleven|twelve|twenty|thirty|eighty|ninety|three|seven|eight|forty|fifty|sixty|" +
  "four|five|nine|two|six|ten)(?:-(?:one|two|three|four|five|six|seven|eight|nine))?\\b";

// A number used pronominally points back at things already named ("four of them", "the two are unrelated") - that is anaphora, not an inventory.
const PRONOMINAL = new RegExp(
  "^(?:is|was|are|were|of|or|and|to|in|on|for|at|by|with|that|which|they|them|it|" +
  "this|these|those|had|have|has|would|will|do|does|did)$",
  "i"
);

// Units and measures: "sixteen bytes" is a value, not an inventory.
const VALUE_NOUN = new RegExp(
  "^(?:byte|bit|word|octet|kib|kb|mib|mb|gb|ms|us|ns|sec|second|minute|hour|day|week|" +
  "month|year|percent|kilobyte|megabyte|hz|khz|mhz|volt|amp|degree|character|char|" +
  "digit|column|line|level|deep|wide|high|long|hop|entry|entrie|slot|place|time|" +
  "signed|unsigned|octet|nibble|" +
  "order|thousand|hundred|million|billion)s?$",
  "i"
);

// The shapes that carry an inventory: `the four gates`, a sentence that opens with a count, and `all four gates`.
// Every shape captures the word after the number, so a value noun ("all eight bits") clears it.
const COUNT_SHAPES = [
  new RegExp("\\bthe\\s+(" + COUNT_WORD + ") ([A-Za-z][\\w-]*)", "gi"),
  new RegExp("(?:^|[.!?:;]\\s|\\*\\*)\\s*(" + COUNT_WORD + ") ([A-Za-z][\\w-]*)", "gi"),
  new RegExp("\\ball\\s+(" + COUNT_WORD + ")(?: ([A-Za-z][\\w-]*))?", "gi"),
];
const COUNT_IN_HEADING = new RegExp("(" + COUNT_WORD + ")(?: ([A-Za-z][\\w-]*))?", "gi");

// A trailing label that only makes sense next to the line above it.
const LEANS_START = /^(likewise|ditto|same|as above|as before|again|its|it|those|these|them|they|the same)\b/i;
const LEANS_END = /\b(too|as well|likewise|again)$/i;
// Trailing comments that are not labels: deferred-work tags and tool directives.
const NOT_A_LABEL = /^(TODO:|BUG:|TEST:|NOLINT|clang-format |IWYU |eslint|prettier|@ts-|istanbul|c8 |nolint|go:|\+build|region|endregion)/;
// A file whose existing statement lines carry labels less often than this does not use the label system; the missing-label check then stays out of it.
const LABEL_HABIT_MIN = 0.2;
const LABEL_HABIT_SAMPLE = 10; // statement lines needed before the file's habit can be judged

//& Entry point

// Lint the changed lines of one file.
//   text     - file content as it is on disk, after formatting
//   original - content before the edit (null for a new file); shows whether the file used labels at all
//   changed  - 1-based numbers of the lines the edit wrote
//   family   - "c", "slash", "rust" or "markdown" (hooks/scope.js)
// Returns the finding lines, one per kind of problem; an empty list when the lines are clean.
function lint({ text, original, changed, family }) {
  const lines = text.split(/\r?\n/);
  const touched = new Set(changed);
  const isChanged = (index) => touched.has(index + 1); // 0-based index in, 1-based set
  if (family === "markdown") return lintMarkdown(lines, isChanged);

  const scan = scanComments(lines);
  const findings = [];
  const add = (found) => {
    if (found) findings.push(found);
  };
  if (family !== "rust") {
    //? In Rust `//!` is the inner doc comment, so neither //! check applies there.
    add(findBangRuns(lines, isChanged));
    add(findBangHeadings(lines, isChanged));
  }
  add(findDocBlockGap(scan, lines, isChanged));
  add(findWording(scan, isChanged));
  add(findCounts(scan.commentText, isChanged, false));
  findHandWraps(scan, lines, isChanged).forEach(add);
  add(findFillerLabels(scan, isChanged));
  add(findNonAscii(scan, isChanged));
  if (family === "c") {
    add(findSplitStatements(lines, isChanged));
    add(findMissingLabels(scan, isChanged, original));
  }
  return findings;
}

// One finding line: "  <kind>: <items> - <fix>".
// The fix travels with every finding, so a reader who never saw an earlier report (a subagent) still knows what to do.
function finding(kind, items, fix) {
  if (!items.length) return null;
  const shown = items.slice(0, MAX_ITEMS).join(", ");
  const more = items.length > MAX_ITEMS ? " (+" + (items.length - MAX_ITEMS) + " more)" : "";
  return "  " + kind + ": " + shown + more + " - " + fix;
}

//& Prefix checks

// A run of 2+ consecutive //! lines was never a hazard - it is an explanation.
function findBangRuns(lines, isChanged) {
  const isBang = (l) => /^\s*\/\/!/.test(l);
  const runs = [];
  let i = 0;
  while (i < lines.length) {
    if (!isBang(lines[i])) {
      i++;
      continue;
    }
    let j = i;
    let touched = false;
    while (j < lines.length && isBang(lines[j])) {
      touched = touched || isChanged(j);
      j++;
    }
    if (j - i >= 2 && touched) runs.push(i + 1 + "-" + j);
    i = j;
  }
  return finding("//! block, lines", runs, "a hazard is one line; an explanation is //?");
}

// //! is a hazard, not a title.
// A //? on the very next line means the //! was being used as a heading for the explanation.
function findBangHeadings(lines, isChanged) {
  const hits = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/^\s*\/\/!/.test(lines[i]) || !/^\s*\/\/\?/.test(lines[i + 1])) continue;
    if (isChanged(i) || isChanged(i + 1)) hits.push(String(i + 1));
  }
  return finding("//! as a heading, line", hits, "drop the //! and let the //? block head itself, or keep the //! alone");
}

// A doc-block's closing */ must be followed by the declaration it documents - never by a comment.
// The @file banner is exempt: file regions (//&) legitimately follow it.
function findDocBlockGap(scan, lines, isChanged) {
  const hits = [];
  for (const block of scan.docBlocks) {
    if (block.hasFileTag) continue;
    let n = block.end + 1;
    while (n < lines.length && lines[n].trim() === "") n++;
    if (n >= lines.length || !scan.commentOnly[n]) continue; // the declaration follows - correct
    let touched = isChanged(n);
    for (let k = block.start; k <= block.end && !touched; k++) touched = isChanged(k);
    if (touched) hits.push(String(n + 1));
  }
  return finding("comment between a doc-block and its declaration, line", hits, "move it into the block (@note), into the body, or make it a TODO tag");
}

//& Wording checks

// Filler wording inside comments.
function findWording(scan, isChanged) {
  const hits = [];
  for (let i = 0; i < scan.commentText.length; i++) {
    const commentText = scan.commentText[i];
    if (!commentText || !isChanged(i)) continue;
    for (const { phrase, re } of BANNED_RE) {
      if (re.test(commentText)) hits.push(i + 1 + ' "' + phrase + '"');
    }
  }
  return finding("filler wording", hits, "name the real thing; no filler, no first person");
}

// A number that counts what the repo contains.
// Only the shapes that are almost always an inventory are matched, and a value noun after the number clears it - a false positive costs a rewrite that was not
// needed, so the check stays narrow on purpose.
function findCounts(texts, isChanged, isMarkdown) {
  const hits = [];
  for (let i = 0; i < texts.length; i++) {
    if (!texts[i] || !isChanged(i)) continue;
    const heading = isMarkdown && /^\s*#{1,6}\s/.test(texts[i]);
    //? Text in backticks is a quoted example, not prose - a page that documents this very rule must be able to show one.
    const text = texts[i].replace(/`[^`]*`/g, "");
    for (const re of heading ? [COUNT_IN_HEADING] : COUNT_SHAPES) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        if (m[2] && (VALUE_NOUN.test(m[2]) || PRONOMINAL.test(m[2]))) continue;
        const item = i + 1 + ' "' + (m[1] + (m[2] ? " " + m[2] : "")).trim() + '"';
        if (!hits.includes(item)) hits.push(item);
      }
    }
  }
  return finding("count of what the repo contains", hits, "drop the number unless it is a value (size, width, limit)");
}

// The comment text of a comment-only line, or null when the line is code.
// `//` lines carry their prefix; lines inside a block comment carry the text after the leading `*`.
function commentBody(scan, lines, i) {
  if (!scan.commentOnly[i]) return null;
  const slash = WRAP_PREFIX.exec(lines[i]);
  if (slash) return { prefix: slash[2], body: slash[3] };
  //? Only inside a block comment: a code line that starts with `*` is a pointer dereference, not a doc-block row.
  const star = scan.inBlock[i] ? WRAP_DOCBODY.exec(lines[i]) : null;
  return star ? { prefix: "*", body: star[1] } : null;
}

// An early break, a line past the cap, two sentences on one line, or a stranded list marker.
function findHandWraps(scan, lines, isChanged) {
  const early = [];
  const long = [];
  const twoSentences = [];
  const orphans = [];
  for (let i = 0; i < lines.length; i++) {
    const cur = commentBody(scan, lines, i);
    if (!cur || !cur.body.trim()) continue;
    if (isChanged(i)) {
      if (lines[i].length > COMMENT_MAX) long.push(String(i + 1));
      if (TWO_SENTENCES.test(cur.body)) twoSentences.push(String(i + 1));
      if (ORPHAN_MARKER.test(lines[i])) orphans.push(String(i + 1));
    }
    if (i + 1 >= lines.length || !(isChanged(i) || isChanged(i + 1))) continue;
    const next = commentBody(scan, lines, i + 1);
    if (!next || !next.body.trim() || !continues(cur, next)) continue;
    if (!UNFINISHED.test(cur.body.trim()) || !RESUMES.test(next.body)) continue;
    // Legal when the next word could not have fitted, and legal when only ONE word could have - a wrap pulls a single word down to avoid a stub tail.
    // Two or more words of unused room means the line was broken by hand.
    const words = next.body.trim().split(/\s+/);
    const need = 1 + (words[0] || "").length + 1 + (words[1] || "").length;
    if (words.length > 1 && lines[i].length + need <= COMMENT_MAX) early.push(String(i + 1));
  }
  return [
    finding("comment broken early, line", early, "one sentence per line; wrap only at " + COMMENT_MAX + " columns"),
    finding("comment over " + COMMENT_MAX + " columns, line", long, "wrap at a word boundary; a doc-block continues aligned under the tag's text"),
    finding("two sentences on one line, line", twoSentences, "one sentence per line"),
    finding("stranded list marker, line", orphans, "keep the marker on the line with its text"),
  ];
}

// Same comment family on both lines, and the second is not a fresh tag or block edge.
function continues(a, b) {
  if (a.prefix !== b.prefix) return false;
  if (a.prefix !== "*") return true;
  return !b.body.startsWith("@") && !b.body.startsWith("*") && !a.body.startsWith("*");
}

// Characters outside ASCII, in code and comments.
// String and character literals are left out: data may need them.
function findNonAscii(scan, isChanged) {
  const hits = [];
  for (let i = 0; i < scan.code.length; i++) {
    if (!isChanged(i)) continue;
    const m = /[^\t\x20-\x7e]/u.exec(scan.code[i] + " " + scan.commentText[i]);
    if (m) hits.push(i + 1 + " (U+" + m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0") + ")");
  }
  return finding("non-ASCII character, line", hits, "source is ASCII only; write - or -- for a dash");
}

//& Label checks

// True when a trailing comment is a label at all.
//? A comment after a lone closer (`}  // namespace knx`, `#endif // GUARD_H`) is written by the formatter or names what closes; tags and tool directives are
//? not labels either.
function isLabel(code, label) {
  const trimmed = code.trim();
  return label !== null && !/^[})\];,\s]*$/.test(trimmed) && !trimmed.startsWith("#") && !NOT_A_LABEL.test(label);
}

// Why a label says nothing alone: "single" for one word, "leans" when it points at the line above, null when it stands.
function labelFault(label) {
  const bare = label.replace(/[.!]+$/, "").trim();
  if (/^\S+$/.test(bare)) return "single";
  return LEANS_START.test(bare) || LEANS_END.test(bare) ? "leans" : null;
}

// A trailing label that says nothing alone: a single word, or one that leans on the line above.
function findFillerLabels(scan, isChanged) {
  const hits = [];
  for (let i = 0; i < scan.label.length; i++) {
    const label = scan.label[i];
    if (!isChanged(i) || !isLabel(scan.code[i], label)) continue;
    if (labelFault(label)) hits.push(i + 1 + ' "' + label + '"');
  }
  return finding("label says nothing alone", hits, "say what the line establishes, or the outcome and its cause");
}

// A statement line with no trailing label (C and C++).
// Stays out of a file whose existing lines do not use labels: matching the file comes first.
function findMissingLabels(scan, isChanged, original) {
  if (typeof original === "string") {
    const before = scanComments(original.split(/\r?\n/));
    const needed = statementLines(before.code);
    const need = needed.filter(Boolean).length;
    const have = needed.filter((n, i) => n && before.label[i] !== null).length;
    if (need >= LABEL_HABIT_SAMPLE && have / need < LABEL_HABIT_MIN) return null;
  }
  const needed = statementLines(scan.code);
  const hits = [];
  for (let i = 0; i < needed.length; i++) {
    if (needed[i] && scan.label[i] === null && isChanged(i)) hits.push(String(i + 1));
  }
  return finding("no label, line", hits, "every statement line carries a trailing label saying what it establishes");
}

// Mark the lines the standard expects a trailing label on.
// Conservative on purpose: a line is marked only when its shape is unambiguous, so an unusual construct is skipped instead of misreported.
function statementLines(code) {
  const needs = [];
  const stack = []; // kind of every block still open: "function", "control", "type", "enum", "init", "other"
  let parens = 0; // parenthesis depth carried in from earlier lines
  for (let i = 0; i < code.length; i++) {
    const continued = parens > 0; // this line continues a statement begun above
    //- Close the blocks that end at the start of the line, so `} else {` is judged in its parent
    let rest = code[i].trim();
    while (rest.startsWith("}")) {
      stack.pop();
      rest = rest.slice(1).trimStart();
    }

    //- Note the block the line sits in, then track what the line itself opens and closes
    const inFunction = stack.includes("function");
    const top = stack[stack.length - 1];
    for (let k = 0; k < rest.length; k++) {
      const ch = rest[k];
      if (ch === "(") parens++;
      else if (ch === ")") parens = Math.max(0, parens - 1);
      else if (ch === "}") stack.pop();
      else if (ch === "{") stack.push(k === rest.length - 1 ? blockKind(rest.slice(0, k).trim(), inFunction) : "init"); // a brace closed on its own line is an initializer
    }

    //- Judge the line: a whole statement only, never a piece of one split across lines
    let need = false;
    if (rest && !rest.startsWith("#") && !continued && parens === 0) {
      if (inFunction && top !== "init") {
        const isStatement = /;$/.test(rest) && !/^[;)\]]*$/.test(rest); // ends a statement and is not a bare closer
        const isHeader = /\{$/.test(rest) && /^(if|else\s+if|for|while|switch)\b/.test(rest); // opens a block on a condition
        need = isStatement || isHeader;
      } else if (top === "type") {
        need = /;$/.test(rest) && !rest.includes("(") && !/^(using|typedef|friend|static_assert)\b/.test(rest); // a field, not a method or an alias
      } else if (top === "enum") {
        need = /^[A-Za-z_]\w*(\s*=[^,{}]*)?,?$/.test(rest); // an enumerator
      }
    }
    needs.push(need);
  }
  return needs;
}

// Name the kind of block a line-ending `{` opens, from the text before it.
function blockKind(head, inFunction) {
  if (head === "") return inFunction ? "control" : "other"; // a bare scope
  if (/^(if|else|for|while|switch|do|try|catch|case|default)\b/.test(head)) return "control";
  const bare = head.replace(/__attribute__\s*\(\([^)]*\)\)/g, "").trim();
  if (!bare.endsWith(")")) {
    if (/\benum\b/.test(bare)) return "enum";
    if (/\b(struct|class|union)\b/.test(bare)) return "type";
  }
  if (/\bnamespace\b/.test(bare) || /^extern\b/.test(bare)) return "other";
  if (/=\s*$/.test(bare)) return "init";
  if (bare.endsWith(")") || /\)\s*(const|noexcept|override|final|\s)*$/.test(bare)) return inFunction ? "control" : "function";
  return inFunction ? "init" : "other";
}

//& Statement shape (C and C++)

// A statement whose parenthesis depth stays open across a newline.
// The formatter aligns the continuation but never rejoins it, so the break looks deliberate and is permanent.
function findSplitStatements(lines, isChanged) {
  const hits = [];
  let depth = 0;
  let start = null;
  let inBlock = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (inBlock) {
      if (t.includes("*/")) inBlock = false;
      continue;
    }
    if (t.startsWith("/*")) {
      if (!t.includes("*/")) inBlock = true;
      continue;
    }
    if (t.startsWith("//") || t.startsWith("*") || t.startsWith("#")) continue;
    const opened = depth;
    for (const ch of codeOnly(lines[i])) {
      if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
    }
    if (opened === 0 && depth > 0) {
      start = i;
    } else if (opened > 0 && depth === 0 && start !== null) {
      let touched = false;
      for (let k = start; k <= i && !touched; k++) touched = isChanged(k);
      if (i > start && touched && !STMT_EXEMPT_TAIL.test(lines[start])) hits.push(start + 1 + " (" + (i - start + 1) + " lines)");
      start = null;
    }
  }
  return finding("statement split across lines, line", hits, "join it on one line; the formatter never rejoins a statement");
}

// Blank strings, chars and a // comment so brackets inside them are never counted.
function codeOnly(line) {
  const out = [];
  for (let i = 0; i < line.length; ) {
    const c = line[i];
    if (c === "/" && line[i + 1] === "/") break;
    if (c === '"' || c === "'") {
      i = skipLiteral(line, i);
      out.push("_");
      continue;
    }
    out.push(c);
    i++;
  }
  return out.join("");
}

//& Markdown

// A page is all prose, so every changed line outside a fence is checked for counts and for the long dash.
// Nothing else in this lint applies to markdown.
function lintMarkdown(lines, isChanged) {
  const prose = [];
  const dashes = [];
  let inFence = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) {
      inFence = !inFence;
      prose.push("");
      continue;
    }
    prose.push(inFence ? "" : lines[i]);
    if (isChanged(i) && /[\u2013\u2014]/.test(lines[i])) dashes.push(String(i + 1));
  }
  return [
    findCounts(prose, isChanged, true),
    finding("long dash, line", dashes, "write - or --"),
  ].filter(Boolean);
}

//& Scanner

// Walk the file once and record, per line:
//   commentText - the comment text on it,
//   commentOnly - whether the line is a comment and nothing else,
//   inBlock     - whether the line starts inside a block comment,
//   code        - the code on it, with comments removed and literals blanked,
//   label       - the text of a `//` comment that trails code, else null,
// plus where the /** ... */ doc-blocks are.
// String, char and backtick literals are skipped so a "//" inside a literal is never treated as a comment.
function scanComments(lines) {
  const commentText = [];
  const commentOnly = [];
  const inBlockAt = [];
  const code = [];
  const label = [];
  const docBlocks = [];
  let inBlock = false;
  let inTick = false; // inside a backtick literal that spans lines (JS template, Go raw string)
  let block = null; // { start, isDoc, text }

  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    const parts = [];
    const codeChars = [];
    let trailing = null;
    let codeSeen = false;
    let i = 0;
    inBlockAt.push(inBlock);

    while (i < line.length) {
      if (inBlock) {
        const close = line.indexOf("*/", i);
        if (close === -1) {
          parts.push(line.slice(i));
          if (block) block.text += " " + line.slice(i);
          i = line.length;
        } else {
          parts.push(line.slice(i, close));
          if (block) block.text += " " + line.slice(i, close);
          i = close + 2;
          inBlock = false;
          if (block && block.isDoc) {
            docBlocks.push({
              start: block.start,
              end: n,
              hasFileTag: /@file\b/.test(block.text),
            });
          }
          block = null;
        }
        continue;
      }
      if (inTick) {
        const close = line.indexOf("`", i);
        codeSeen = true;
        if (close === -1) {
          i = line.length;
        } else {
          inTick = false;
          i = close + 1;
        }
        continue;
      }

      const ch = line[i];
      if (ch === '"' || ch === "'") {
        i = skipLiteral(line, i);
        codeChars.push(ch, ch);
        codeSeen = true;
        continue;
      }
      if (ch === "`") {
        inTick = true;
        codeChars.push("`", "`");
        i++;
        continue;
      }
      if (ch === "/" && line[i + 1] === "/") {
        const text = line.slice(i + 2);
        parts.push(text);
        if (codeSeen) trailing = text.trim();
        i = line.length;
        continue;
      }
      if (ch === "/" && line[i + 1] === "*") {
        const isDoc = line[i + 2] === "*" && line[i + 3] !== "/";
        inBlock = true;
        block = { start: n, isDoc, text: "" };
        i += isDoc ? 3 : 2;
        continue;
      }
      if (!/\s/.test(ch)) codeSeen = true;
      codeChars.push(ch);
      i++;
    }

    commentText.push(parts.join(" ").trim());
    commentOnly.push(!codeSeen && parts.length > 0);
    code.push(codeChars.join(""));
    label.push(trailing);
  }
  return { commentText, commentOnly, inBlock: inBlockAt, code, label, docBlocks };
}

// Return the index just past a "..." or '...' literal, honoring backslash escapes.
function skipLiteral(line, start) {
  const quote = line[start];
  let i = start + 1;
  while (i < line.length) {
    if (line[i] === "\\") {
      i += 2;
      continue;
    }
    if (line[i] === quote) return i + 1;
    i++;
  }
  return line.length;
}

module.exports = { lint, scanComments, statementLines, isLabel, labelFault };
