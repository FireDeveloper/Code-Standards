#!/usr/bin/env node
// code-standards - check that comments still match the code they describe.
//
// One implementation, several callers:
//   --file <path>   one file                        (by hand)
//   --all           the whole project               (CI, or by hand; exit 1 on findings)
//   runTurn()       the files touched this turn     (hooks/turn-verify.js)
//
// Checks:
//   A  doc-block vs signature - @param names, @return vs void, @retval vs the body, and a contract left on a definition whose header already declares it.
//   B  runTurn() only - a comment that still names a function, macro or variable this turn removed from the project.
//
// Parsing is deliberately conservative: anything it cannot read confidently is skipped.
// A missed finding is better than a false one.

const fs = require("fs");
const path = require("path");
const { inScope, topOf, userCodeRanges, editableRanges, changedLines } = require("../hooks/scope.js");

const C_EXTS = new Set([".c", ".h", ".cpp", ".hpp", ".cc", ".cxx", ".hxx", ".inl", ".ipp"]);
const HEADER_EXTS = [".h", ".hpp", ".hxx"];
const SKIP_DIRS = new Set([
  ".git", "node_modules", "build", "Build", "out", "dist", "obj",
  "Debug", "Release", ".venv", "venv", "__pycache__", ".cache",
  "Drivers", "Middlewares",
]);

const MAX_WALK_FILES = 5000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_REMOVED_SYMBOLS = 200; // candidates carried into the project walk

//& Scanning

// Return { code, comments }: `code` is the source with every comment blanked out (line structure preserved) so signatures and bodies can be parsed without
// tripping over comment text; `comments` is [{line, text}] for the comment checks.
function scan(text) {
  const out = [];
  const comments = [];
  let i = 0;
  let line = 1;
  const push = (ch) => {
    out.push(ch);
    if (ch === "\n") line++;
  };
  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === '"' || ch === "'") {
      const end = skipLiteral(text, i);
      for (let k = i; k < end; k++) push(text[k]);
      i = end;
      continue;
    }
    if (ch === "/" && next === "/") {
      const end = text.indexOf("\n", i);
      const stop = end === -1 ? text.length : end;
      comments.push({ line, text: text.slice(i + 2, stop) });
      for (let k = i; k < stop; k++) out.push(" ");
      i = stop;
      continue;
    }
    if (ch === "/" && next === "*") {
      const close = text.indexOf("*/", i + 2);
      const stop = close === -1 ? text.length : close + 2;
      const startLine = line;
      comments.push({ line: startLine, text: text.slice(i + 2, Math.max(i + 2, stop - 2)) });
      for (let k = i; k < stop; k++) push(text[k] === "\n" ? "\n" : " ");
      i = stop;
      continue;
    }
    push(ch);
    i++;
  }
  return { code: out.join(""), comments };
}

function skipLiteral(text, start) {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    if (text[i] === quote || text[i] === "\n") return i + 1;
    i++;
  }
  return text.length;
}

// Doc-blocks: /** ... */ with their line span and raw text.
function findDocBlocks(text) {
  const blocks = [];
  const lineAt = lineIndex(text);
  let i = 0;
  while ((i = text.indexOf("/**", i)) !== -1) {
    const close = text.indexOf("*/", i + 3);
    if (close === -1) break;
    blocks.push({
      start: lineAt(i),
      end: lineAt(close),
      endOffset: close + 2,
      text: text.slice(i + 3, close),
    });
    i = close + 2;
  }
  return blocks;
}

// Line lookup for one text: returns a function that turns an offset into its 1-based line.
//? Counting newlines from the top for every doc-block is quadratic: on a file of a few megabytes the Stop hook ran past its timeout.
function lineIndex(text) {
  const starts = [0]; // offset at which each line starts
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return (offset) => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (starts[mid] <= offset) low = mid;
      else high = mid - 1;
    }
    return low + 1;
  };
}

// Every identifier in a piece of comment-free code.
function identifiers(code) {
  return new Set(code.match(/\b[A-Za-z_]\w*\b/g) || []);
}

//& Declarations

// Read the declaration that follows a doc-block.
// Returns null when there is nothing there, or when the construct is not confidently a function.
//   lineAt - line lookup of `code`, from lineIndex()
function declarationAfter(code, offset, lineAt) {
  let i = offset;
  //- Skip whitespace; anything else starts the declaration
  while (i < code.length && /\s/.test(code[i])) i++;
  if (i >= code.length) return null;
  const startLine = lineAt(i);

  //- Collect up to the terminator that ends a declaration or opens a body
  let decl = "";
  let depth = 0;
  while (i < code.length && decl.length < 2000) {
    const ch = code[i];
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (depth === 0 && (ch === "{" || ch === ";")) {
      decl += ch;
      break;
    }
    decl += ch;
    i++;
  }
  const terminator = decl.slice(-1);
  if (terminator !== "{" && terminator !== ";") return null;
  return { text: decl, startLine, endLine: lineAt(i), bodyStart: i, isDefinition: terminator === "{" };
}

// Words in front of a return type that say how a function is stored or bound, not what it returns.
const SPECIFIERS = /\b(?:explicit|virtual|static|inline|constexpr|consteval|friend|extern|typename|__weak|__inline|__attribute__\s*\(\([^)]*\)\))(?![A-Za-z0-9_])/g;

// Parse a declaration into { returnType, name, params, isVoidReturn }.
// Returns null for anything that is not plainly a function - macros, typedefs, initializers, function pointers, varargs, unnamed parameters, operators.
function parseFunction(decl) {
  const flat = decl.replace(/\s+/g, " ").trim();
  if (/^(#|typedef\b|struct\b|union\b|enum\b|extern\s+"C")/.test(flat)) return null;
  if (flat.includes("=") || /\boperator\b/.test(flat)) return null;
  const open = flat.indexOf("(");
  const close = flat.lastIndexOf(")");
  if (open === -1 || close === -1 || close < open) return null;

  const head = flat.slice(0, open).trim();
  const paramsRaw = flat.slice(open + 1, close).trim();
  if (paramsRaw.includes("(") || paramsRaw.includes("...")) return null; // fn pointer / varargs

  //? A C++ member is defined as `Type Class::name(...)`: the qualifier belongs to the name, not to the return type.
  const headMatch = head.match(/^(.*?)((?:[A-Za-z_]\w*\s*::\s*)*[A-Za-z_]\w*)$/);
  if (!headMatch) return null;
  //? Specifiers are not a type: `explicit Foo(...)` is a constructor and `virtual ~Foo()` a destructor, and neither returns anything to document.
  const returnType = headMatch[1].replace(SPECIFIERS, " ").replace(/\[\[[^\]]*\]\]/g, " ").replace(/\s+/g, " ").trim();
  const name = headMatch[2].split("::").pop().trim();
  if (!/[A-Za-z_]/.test(returnType)) return null;     // a bare call, a constructor or a destructor - no return type to document
  if (/^(if|for|while|switch|return|else|do)$/.test(name)) return null;

  //- Parameter names, or bail out if any parameter is unnamed
  const params = [];
  if (paramsRaw !== "" && paramsRaw !== "void") {
    for (const raw of paramsRaw.split(",")) {
      const part = raw.trim().replace(/\[[^\]]*\]/g, "");        // drop array brackets
      const m = part.match(/([A-Za-z_]\w*)\s*$/);
      if (!m) return null;                                        // unnamed parameter
      const pname = m[1];
      if (/^(void|char|short|int|long|float|double|unsigned|signed|const|volatile|struct|union|enum|bool)$/.test(pname)) {
        return null;                                              // type only, no name
      }
      //? One token, or a last token that is spelled like a type (`uint8_t`, `frame_ts`), is an unnamed parameter - there is no name to check a @param against.
      if (part.split(/[\s*&]+/).filter(Boolean).length < 2 || /_t[se]?$/.test(pname)) return null;
      params.push(pname);
    }
  }

  //? Decided from the last type token, so a section macro or a template header in front (`NVM_IRAM_SECTION void`, `template <T> void`) cannot hide a void.
  const isVoidReturn = /(^|[\s>])void$/.test(returnType);
  return { returnType, name, params, isVoidReturn };
}

// Body text of a definition, from the opening brace.
//   lineAt - line lookup of `code`, from lineIndex()
function bodyOf(code, braceOffset, lineAt) {
  let depth = 0;
  for (let i = braceOffset; i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}") {
      depth--;
      if (depth === 0) return { text: code.slice(braceOffset, i + 1), endLine: lineAt(i) };
    }
  }
  return { text: code.slice(braceOffset), endLine: lineAt(code.length - 1) };
}

const headerCode = new Map(); // header path -> its comment-free code, or null when there is no such file

// True when a header beside the source declares the function.
// The standard keeps a header next to its source, so that sibling is the one place a public contract can live.
function declaredInSiblingHeader(file, name) {
  const base = file.slice(0, file.length - path.extname(file).length);
  const call = new RegExp("\\b" + name + "\\s*\\(");
  for (const ext of HEADER_EXTS) {
    const header = base + ext;
    if (!headerCode.has(header)) {
      try {
        headerCode.set(header, scan(fs.readFileSync(header, "utf8")).code);
      } catch (_e) {
        headerCode.set(header, null); // no such header
      }
    }
    const code = headerCode.get(header);
    if (code !== null && call.test(code)) return true;
  }
  return false;
}

//& Doxygen tags

function parseDoxygen(blockText) {
  const params = [];
  const retvals = [];
  let hasReturn = false;
  let hasFile = false;
  for (const line of blockText.split("\n")) {
    const body = line.replace(/^\s*\*?\s?/, "");
    let m = body.match(/@param\s*(?:\[[^\]]*\])?\s+([A-Za-z_]\w*)/);
    if (m) params.push(m[1]);
    m = body.match(/@retval\s+((?:[A-Za-z_]\w*::)*[A-Za-z_]\w*)/);
    if (m && !retvals.includes(m[1])) retvals.push(m[1]);
    if (/@returns?\b/.test(body)) hasReturn = true;
    if (/@file\b/.test(body)) hasFile = true;
  }
  return { params, retvals, hasReturn, hasFile };
}

//& Check A - doc-block vs signature

// A `return` whose value is computed (a variable, a call) can produce any code a callee produces, so the body alone cannot disprove a @retval.
const RETURNS_COMPUTED = /\breturn\s+(?!(?:[A-Za-z_]\w*::)*[A-Z][A-Z0-9_]*\s*;|true\s*;|false\s*;|nullptr\s*;|-?\d[\w.]*\s*;)[^;]+;/;

// Findings for one file: [{ file, line, message, range }].
// `range` is the [first, last] line span the finding is about, so a caller can keep only what an edit touched.
//   root - the session's project folder; with it, a `Core/` file that has no USER CODE marker counts as generated
function checkDocBlocks(file, text, root) {
  const findings = [];
  const { code } = scan(text);
  const lineAt = lineIndex(code);
  const isHeader = HEADER_EXTS.includes(path.extname(file).toLowerCase());
  const shown = root ? displayPath(file, root) : file;

  //? In a Cube file only the USER CODE interiors are ours: a doc-block on generated code is the generator's business.
  const ranges = root ? editableRanges(file, text, root) : userCodeRanges(text);
  if (ranges === null) return findings;
  const editable = (line) => !ranges.length || ranges.some(([first, last]) => line >= first && line <= last);

  for (const block of findDocBlocks(text)) {
    if (!editable(block.start)) continue;
    const doc = parseDoxygen(block.text);
    if (doc.hasFile) continue;                       // file banner, not a function
    const decl = declarationAfter(code, block.endOffset, lineAt);
    if (!decl) continue;
    const fn = parseFunction(decl.text);
    if (!fn) continue;                               // not confidently a function - stay silent

    const documented = doc.params.length > 0 || doc.hasReturn || doc.retvals.length > 0;
    const isStatic = /(^|[^A-Za-z0-9_])static[^A-Za-z0-9_]/.test(decl.text);
    //! Only a definition has a body, so the @retval check below cannot run on a prototype.
    const body = decl.isDefinition ? bodyOf(code, decl.bodyStart, lineAt) : null;
    const range = [block.start, body ? body.endLine : decl.endLine];
    const add = (message, span) => findings.push({ file: shown, line: block.start, message, range: span || range });

    //- Placement: a contract that a sibling header declares lives there, never on the definition as well
    if (!decl.isDefinition) {
      if (!isHeader || !documented) continue;         // bare prototype, or a forward declaration in a .c
    } else if (isHeader) {
      continue;                                       // a definition in a header is not this check's business
    } else if (documented && !isStatic && declaredInSiblingHeader(file, fn.name)) {
      //? Judged on the doc-block's own lines: a block written under an older rule is a migration item, not a fault of whoever edits the body next.
      add("doc-block on the `" + fn.name + "` definition - its header declares it, so the contract belongs on that declaration", [block.start, block.end]);
      continue;
    }

    //- @param names against the real parameter list
    for (const documentedName of doc.params) {
      if (!fn.params.includes(documentedName)) {
        add("`" + fn.name + "` documents @param " + documentedName + ", which is not a parameter (" + (fn.params.join(", ") || "none") + ")");
      }
    }
    for (const actual of fn.params) {
      if (!doc.params.includes(actual)) add("`" + fn.name + "` parameter " + actual + " has no @param");
    }

    //- @return against the return type
    if (fn.isVoidReturn && doc.hasReturn) add("`" + fn.name + "` is void but documents @return");
    if (!fn.isVoidReturn && !doc.hasReturn) add("`" + fn.name + "` returns " + fn.returnType + " but has no @return");

    //- @retval symbols must appear in the body, unless the body returns a computed value
    if (!body || RETURNS_COMPUTED.test(body.text)) continue;
    for (const retval of doc.retvals) {
      const used = new RegExp("\\b" + retval.split("::").pop() + "\\b").test(body.text); // `Status::OK` is produced by a body that says `OK`
      if (!used) add("`" + fn.name + "` documents @retval " + retval + ", which the body never produces");
    }
  }
  return findings;
}

//& Check B - comments naming a symbol this turn removed

// A name is worth tracking only when it cannot be mistaken for a plain word.
function isSymbolShaped(name) {
  return name.length >= 4 && (name.includes("_") || /[a-z][A-Z]/.test(name));
}

// Comments that still name a symbol the turn's edits removed from the project.
//   snapshots - [{ file, original }] from the turn folder
//   root      - the session's project folder
function checkRemovedSymbols(snapshots, root) {
  //- Candidates per project: names in a file's earlier code that its current code no longer has
  const byTop = new Map();
  for (const { file, original } of snapshots) {
    if (typeof original !== "string" || !C_EXTS.has(path.extname(file).toLowerCase())) continue; // a new file removed nothing
    let current = "";
    try {
      current = fs.readFileSync(file, "utf8");
    } catch (_e) {
      // the file was deleted - everything it defined is a candidate
    }
    const now = identifiers(scan(current).code);
    const top = topOf(file, root) || root;
    const candidates = byTop.get(top) || new Set();
    for (const name of identifiers(scan(original).code)) {
      if (!now.has(name) && isSymbolShaped(name) && candidates.size < MAX_REMOVED_SYMBOLS) candidates.add(name);
    }
    byTop.set(top, candidates);
  }

  //- One walk per project: drop every candidate that still exists somewhere, and collect the comments naming the rest
  const findings = [];
  for (const [top, candidates] of byTop) {
    if (!candidates.size) continue;
    const named = new RegExp("\\b(" + [...candidates].join("|") + ")\\b", "g");
    const mentions = [];
    for (const file of walkSources(top)) {
      let text;
      try {
        text = fs.readFileSync(file, "utf8");
      } catch (_e) {
        continue;
      }
      const { code, comments } = scan(text);
      //? A fresh walk, never a cached index: a cache built before this turn would still hold the symbol that was just removed.
      for (const name of identifiers(code)) candidates.delete(name);
      for (const comment of comments) {
        for (const m of comment.text.matchAll(named)) mentions.push({ file, line: comment.line, symbol: m[1] });
      }
    }
    for (const mention of mentions) {
      if (!candidates.has(mention.symbol) || !inScope(mention.file, root)) continue;
      findings.push({
        file: displayPath(mention.file, root),
        line: mention.line,
        message: "comment names `" + mention.symbol + "`, which this turn removed from the project (renamed or deleted?)",
      });
    }
  }
  return findings;
}

//& Walking

// Every C/C++ source below a folder, vendored and build trees pruned.
function* walkSources(root) {
  const stack = [root];
  let seen = 0;
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_e) {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name) || entry.name.startsWith(".")) continue;
        stack.push(full);
        continue;
      }
      if (!C_EXTS.has(path.extname(entry.name).toLowerCase())) continue;
      try {
        if (fs.statSync(full).size > MAX_FILE_BYTES) continue;
      } catch (_e) {
        continue;
      }
      if (++seen > MAX_WALK_FILES) return;
      yield full;
    }
  }
}

function displayPath(file, root) {
  const rel = path.relative(root, file);
  return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : file;
}

//& Running the checks

function checkOneFile(file, root) {
  try {
    return checkDocBlocks(file, fs.readFileSync(file, "utf8"), root);
  } catch (_e) {
    return [];
  }
}

// --file and --all: every finding in the named files.
function run(argv) {
  const opts = parseArgs(argv);
  const root = opts.root || findRoot(opts.files[0] || process.cwd());
  const files = opts.mode === "file" ? opts.files.map((f) => path.resolve(f)) : [...walkSources(root)];
  let findings = [];
  for (const file of files) {
    if (!C_EXTS.has(path.extname(file).toLowerCase()) || !fs.existsSync(file) || !inScope(file, root)) continue;
    findings = findings.concat(checkOneFile(file, root));
  }
  return { findings, root, files };
}

// The end-of-turn check: findings on what this turn changed, and nothing else.
//   snapshots - [{ file, original }]: each touched file with its content before the turn (null for a new file)
//   root      - the session's project folder
//? Changed lines come from the snapshot, never from git: a session folder that holds several repositories, or a submodule, has no single diff to ask.
function runTurn(snapshots, root) {
  let findings = [];
  for (const { file, original } of snapshots) {
    if (!C_EXTS.has(path.extname(file).toLowerCase()) || !fs.existsSync(file) || !inScope(file, root)) continue;
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (_e) {
      continue;
    }
    const changed = changedLines(original, text);
    if (!changed || !changed.length) continue;
    const touched = (f) => changed.some((line) => line >= f.range[0] && line <= f.range[1]);
    findings = findings.concat(checkDocBlocks(file, text, root).filter(touched));
  }
  return findings.concat(checkRemovedSymbols(snapshots, root));
}

//& Args, output

function findRoot(start) {
  let dir = path.resolve(fs.existsSync(start) && fs.statSync(start).isDirectory() ? start : path.dirname(start));
  for (;;) {
    if (fs.existsSync(path.join(dir, ".git"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(start);
    dir = parent;
  }
}

function parseArgs(argv) {
  const opts = { mode: "all", files: [], json: false, root: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--file") {
      opts.mode = "file";
      opts.files.push(argv[++i]);
    } else if (arg === "--all") {
      opts.mode = "all";
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--root") {
      opts.root = path.resolve(argv[++i]);
    }
  }
  return opts;
}

// One line per finding: "file:line: message".
// With `limits` ({ maxChars, maxLines }) the list is cut to fit and closes with a count of what was left out.
function formatFindings(findings, limits) {
  const lines = findings.map((f) => f.file + ":" + f.line + ": " + f.message);
  if (!limits) return lines.join("\n");
  const kept = [];
  let chars = 0;
  for (const line of lines) {
    if (kept.length >= limits.maxLines - 1 || chars + line.length + 1 > limits.maxChars - 40) break; // room is kept for the closing count
    kept.push(line);
    chars += line.length + 1;
  }
  if (kept.length < lines.length) kept.push("... " + (lines.length - kept.length) + " more");
  return kept.join("\n");
}

if (require.main === module) {
  let result;
  try {
    result = run(process.argv.slice(2));
  } catch (e) {
    process.stderr.write("check-comment-binding: " + (e && e.message) + "\n");
    process.exit(2);
  }
  if (process.argv.includes("--json")) {
    process.stdout.write(JSON.stringify(result) + "\n");
  } else if (result.findings.length) {
    process.stdout.write(formatFindings(result.findings) + "\n");
  }
  process.exitCode = result.findings.length ? 1 : 0;
}

module.exports = { run, runTurn, checkDocBlocks, checkRemovedSymbols, formatFindings, walkSources };
